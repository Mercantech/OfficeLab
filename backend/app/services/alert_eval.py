"""Evaluate offline/threshold alerts and persist alert_events (Discord optional)."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db.session import SessionLocal
from app.models import AlertState
from app.schemas.metrics import ContainerInfo
from app.services.alerts import record_alert
from app.services.metrics import list_servers

logger = logging.getLogger(__name__)


def _container_issue(container: ContainerInfo) -> bool:
    return (
        container.state.lower() in {"restarting", "dead"}
        or re.match(r"^exited \([1-9]\d*\)", container.status, re.IGNORECASE) is not None
        or re.search(r"\bunhealthy\b", container.status, re.IGNORECASE) is not None
    )


def _should_alert(db: Session, server_id: str, kind: str, message: str) -> bool:
    now = datetime.now(timezone.utc)
    state = db.scalar(
        select(AlertState).where(AlertState.server_id == server_id, AlertState.kind == kind)
    )
    if kind == "container" and state and state.last_message == message:
        return False
    if state and state.last_alerted_at:
        last = state.last_alerted_at
        if last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        if (now - last).total_seconds() < settings.alert_cooldown_seconds:
            return False
    if state is None:
        state = AlertState(server_id=server_id, kind=kind)
        db.add(state)
    state.last_alerted_at = now
    state.last_message = message
    db.commit()
    record_alert(db, server_id=server_id, kind=kind, message=message)
    return True


def evaluate_alerts() -> list[str]:
    """Run threshold/offline checks. Returns new alert messages."""
    db = SessionLocal()
    messages: list[str] = []
    try:
        servers = list_servers(db)
        for server in servers:
            label = server.display_name or server.hostname or server.id
            # A provisioned machine isn't down before its first heartbeat.
            if server.last_seen_at is None:
                continue
            if not server.online:
                msg = f"🔴 **{label}** er offline"
                if _should_alert(db, server.id, "offline", msg):
                    messages.append(msg)
                continue
            latest = server.latest
            if latest is None:
                continue
            broken = sorted(c.name for c in server.containers if _container_issue(c))
            if broken:
                msg = f"**{label}** · {len(broken)} containerfejl · " + ", ".join(broken[:3])
                if _should_alert(db, server.id, "container", msg):
                    messages.append(msg)
            elif server.containers:
                # Rearm notifications after recovery, not on a missing Docker inventory.
                prior = db.scalar(select(AlertState).where(
                    AlertState.server_id == server.id, AlertState.kind == "container"
                ))
                if prior and prior.last_message:
                    prior.last_message = None
                    prior.last_alerted_at = None
                    db.commit()
            checks = [
                ("cpu", latest.cpu_percent, settings.alert_cpu_percent, f"CPU {latest.cpu_percent:.0f}%"),
                ("ram", latest.ram_percent, settings.alert_ram_percent, f"RAM {latest.ram_percent:.0f}%"),
                ("disk", latest.disk_percent, settings.alert_disk_percent, f"Disk {latest.disk_percent:.0f}%"),
            ]
            for kind, value, threshold, detail in checks:
                if value >= threshold:
                    msg = f"⚠️ **{label}** {detail} (grænse {threshold:.0f}%)"
                    if _should_alert(db, server.id, kind, msg):
                        messages.append(msg)
    except Exception:
        logger.exception("Alert evaluation failed")
    finally:
        db.close()
    return messages
