from __future__ import annotations

import logging
import time
from datetime import datetime, timezone

import httpx
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import ServiceCheck, ServiceCheckResult
from app.schemas.metrics import ServiceCheckLatest

logger = logging.getLogger(__name__)


def parse_service_checks_env(raw: str) -> list[tuple[str, str, int]]:
    """Format: name|url|seconds,name2|url2|seconds"""
    items: list[tuple[str, str, int]] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        bits = [b.strip() for b in part.split("|")]
        if len(bits) < 2:
            continue
        name, url = bits[0], bits[1]
        interval = 60
        if len(bits) >= 3:
            try:
                interval = max(15, int(bits[2]))
            except ValueError:
                interval = 60
        if name and url:
            items.append((name, url, interval))
    return items


def sync_checks_from_env(db: Session) -> None:
    desired = parse_service_checks_env(settings.service_checks)
    if not desired:
        return
    existing = {c.name: c for c in db.scalars(select(ServiceCheck)).all()}
    seen: set[str] = set()
    for name, url, interval in desired:
        seen.add(name)
        row = existing.get(name)
        if row is None:
            db.add(ServiceCheck(name=name, url=url, interval_seconds=interval, enabled=True))
        else:
            row.url = url
            row.interval_seconds = interval
            row.enabled = True
    # disable checks removed from env
    for name, row in existing.items():
        if name not in seen:
            row.enabled = False
    db.commit()


def run_due_checks(db: Session) -> int:
    sync_checks_from_env(db)
    checks = list(db.scalars(select(ServiceCheck).where(ServiceCheck.enabled.is_(True))).all())
    ran = 0
    now = datetime.now(timezone.utc)
    for check in checks:
        latest = db.scalar(
            select(ServiceCheckResult)
            .where(ServiceCheckResult.check_id == check.id)
            .order_by(desc(ServiceCheckResult.checked_at))
            .limit(1)
        )
        if latest and latest.checked_at:
            last = latest.checked_at
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            if (now - last).total_seconds() < check.interval_seconds:
                continue
        _run_one(db, check)
        ran += 1
    return ran


def _run_one(db: Session, check: ServiceCheck) -> None:
    started = time.perf_counter()
    ok = False
    status_code: int | None = None
    error: str | None = None
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True, headers={"User-Agent": "OfficeLab/1.0 (+https://office.mercantec.tech)"}) as client:
            response = client.get(check.url)
            status_code = response.status_code
            ok = 200 <= response.status_code < 400
            if not ok:
                error = f"HTTP {response.status_code}"
    except Exception as exc:
        error = str(exc)[:500]
    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    db.add(
        ServiceCheckResult(
            check_id=check.id,
            ok=ok,
            status_code=status_code,
            latency_ms=latency_ms,
            error=error,
        )
    )
    db.commit()


def list_checks(db: Session) -> list[ServiceCheckLatest]:
    checks = list(db.scalars(select(ServiceCheck).order_by(ServiceCheck.name)).all())
    out: list[ServiceCheckLatest] = []
    for check in checks:
        latest = db.scalar(
            select(ServiceCheckResult)
            .where(ServiceCheckResult.check_id == check.id)
            .order_by(desc(ServiceCheckResult.checked_at))
            .limit(1)
        )
        out.append(
            ServiceCheckLatest(
                id=check.id,
                name=check.name,
                url=check.url,
                interval_seconds=check.interval_seconds,
                enabled=check.enabled,
                ok=latest.ok if latest else None,
                status_code=latest.status_code if latest else None,
                latency_ms=latest.latency_ms if latest else None,
                error=latest.error if latest else None,
                checked_at=latest.checked_at if latest else None,
            )
        )
    return out
