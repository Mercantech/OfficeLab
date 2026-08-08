from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, desc, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import MetricSample, Server
from app.schemas.metrics import (
    CompareResponse,
    CompareSeries,
    ContainerInfo,
    DiskMetric,
    DowntimeInterval,
    GpuInfo,
    HardwareInfo,
    HistoryPoint,
    HistoryResponse,
    HostExtras,
    IngestPayload,
    MetricSnapshot,
    NetInterface,
    ServerDetail,
    ServerSummary,
    TemperatureReading,
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _pct(used: int, total: int) -> float:
    if total <= 0:
        return 0.0
    return round((used / total) * 100.0, 2)


def _is_online(last_seen: datetime | None) -> bool:
    if last_seen is None:
        return False
    if last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=timezone.utc)
    age = (_utcnow() - last_seen).total_seconds()
    return age <= settings.offline_timeout_seconds


def _parse_containers(raw) -> list[ContainerInfo]:
    if not isinstance(raw, list):
        return []
    out: list[ContainerInfo] = []
    for item in raw:
        if isinstance(item, dict):
            try:
                out.append(ContainerInfo.model_validate(item))
            except Exception:
                continue
    return out


def _parse_host_extras(raw) -> HostExtras:
    if not isinstance(raw, dict):
        return HostExtras()
    temps = [TemperatureReading(**t) for t in raw.get("temperatures") or [] if isinstance(t, dict)]
    gpus = [GpuInfo(**g) for g in raw.get("gpus") or [] if isinstance(g, dict)]
    ifaces = [NetInterface(**n) for n in raw.get("net_interfaces") or [] if isinstance(n, dict)]
    return HostExtras(temperatures=temps, gpus=gpus, net_interfaces=ifaces)


def _hardware_from(server: Server, latest: MetricSample | None) -> HardwareInfo:
    return HardwareInfo(
        cpu_model=server.cpu_model,
        cpu_cores_physical=server.cpu_cores_physical,
        cpu_cores_logical=server.cpu_cores_logical,
        cpu_freq_mhz=server.cpu_freq_mhz,
        os_name=server.os_name,
        ram_total_bytes=latest.ram_total_bytes if latest else None,
        disk_total_bytes=latest.disk_total_bytes if latest else None,
    )


def _sample_to_snapshot(sample: MetricSample) -> MetricSnapshot:
    disks_raw = sample.disks or []
    disks: list[DiskMetric] = []
    if isinstance(disks_raw, list):
        for item in disks_raw:
            if isinstance(item, dict):
                disks.append(DiskMetric(**item))
    return MetricSnapshot(
        collected_at=sample.collected_at,
        cpu_percent=sample.cpu_percent,
        ram_used_bytes=sample.ram_used_bytes,
        ram_total_bytes=sample.ram_total_bytes,
        ram_percent=_pct(sample.ram_used_bytes, sample.ram_total_bytes),
        disk_used_bytes=sample.disk_used_bytes,
        disk_total_bytes=sample.disk_total_bytes,
        disk_percent=_pct(sample.disk_used_bytes, sample.disk_total_bytes),
        load_1=sample.load_1,
        load_5=sample.load_5,
        load_15=sample.load_15,
        uptime_seconds=sample.uptime_seconds,
        net_rx_bytes=sample.net_rx_bytes,
        net_tx_bytes=sample.net_tx_bytes,
        disks=disks,
    )


def _to_summary(server: Server, latest: MetricSample | None) -> ServerSummary:
    containers = _parse_containers(server.containers)
    running = sum(1 for c in containers if (c.state or "").lower() == "running")
    return ServerSummary(
        id=server.id,
        hostname=server.hostname,
        display_name=server.display_name,
        online=_is_online(server.last_seen_at),
        last_seen_at=server.last_seen_at,
        hardware=_hardware_from(server, latest),
        containers=containers,
        host_extras=_parse_host_extras(server.host_extras),
        container_count=len(containers),
        container_running=running,
        latest=_sample_to_snapshot(latest) if latest else None,
    )


def ingest_metrics(db: Session, payload: IngestPayload) -> Server:
    collected_at = payload.collected_at or _utcnow()
    if collected_at.tzinfo is None:
        collected_at = collected_at.replace(tzinfo=timezone.utc)

    server = db.get(Server, payload.server_id)
    if server is None:
        server = Server(
            id=payload.server_id,
            hostname=payload.hostname,
            display_name=payload.display_name,
            last_seen_at=collected_at,
        )
        db.add(server)
    else:
        server.hostname = payload.hostname
        if payload.display_name is not None:
            server.display_name = payload.display_name
        server.last_seen_at = collected_at

    if payload.cpu_model is not None:
        server.cpu_model = payload.cpu_model
    if payload.cpu_cores_physical is not None:
        server.cpu_cores_physical = payload.cpu_cores_physical
    if payload.cpu_cores_logical is not None:
        server.cpu_cores_logical = payload.cpu_cores_logical
    if payload.cpu_freq_mhz is not None:
        server.cpu_freq_mhz = payload.cpu_freq_mhz
    if payload.os_name is not None:
        server.os_name = payload.os_name

    containers_payload = [c.model_dump() for c in payload.containers]
    host_extras = {
        "temperatures": [t.model_dump() for t in payload.temperatures],
        "gpus": [g.model_dump() for g in payload.gpus],
        "net_interfaces": [n.model_dump() for n in payload.net_interfaces],
    }
    server.containers = containers_payload
    server.host_extras = host_extras

    extra = dict(payload.extra or {})
    extra.update(host_extras)
    if containers_payload:
        extra["containers"] = containers_payload

    disks_payload = [d.model_dump() for d in payload.disks]
    sample = MetricSample(
        server_id=payload.server_id,
        collected_at=collected_at,
        cpu_percent=payload.cpu_percent,
        ram_used_bytes=payload.ram_used_bytes,
        ram_total_bytes=payload.ram_total_bytes,
        disk_used_bytes=payload.disk_used_bytes,
        disk_total_bytes=payload.disk_total_bytes,
        load_1=payload.load_1,
        load_5=payload.load_5,
        load_15=payload.load_15,
        uptime_seconds=payload.uptime_seconds,
        net_rx_bytes=payload.net_rx_bytes,
        net_tx_bytes=payload.net_tx_bytes,
        disks=disks_payload or None,
        extra=extra or None,
    )
    db.add(sample)
    db.commit()
    db.refresh(server)
    return server


def _latest_sample(db: Session, server_id: str) -> MetricSample | None:
    return db.scalar(
        select(MetricSample)
        .where(MetricSample.server_id == server_id)
        .order_by(desc(MetricSample.collected_at))
        .limit(1)
    )


def list_servers(db: Session) -> list[ServerSummary]:
    servers = list(db.scalars(select(Server).order_by(Server.id)).all())
    return [_to_summary(server, _latest_sample(db, server.id)) for server in servers]


def get_server(db: Session, server_id: str) -> ServerDetail | None:
    server = db.get(Server, server_id)
    if server is None:
        return None
    summary = _to_summary(server, _latest_sample(db, server.id))
    return ServerDetail(**summary.model_dump())


_RANGE_MAP = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}


def _compute_downtime(samples: list[MetricSample], range_end: datetime) -> list[DowntimeInterval]:
    if not samples:
        return []
    gap = settings.offline_timeout_seconds
    downtime: list[DowntimeInterval] = []
    prev = samples[0].collected_at
    if prev.tzinfo is None:
        prev = prev.replace(tzinfo=timezone.utc)
    for sample in samples[1:]:
        ts = sample.collected_at
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        delta = (ts - prev).total_seconds()
        if delta > gap:
            downtime.append(DowntimeInterval(start=prev, end=ts))
        prev = ts
    # trailing offline if last sample is old
    if (range_end - prev).total_seconds() > gap:
        downtime.append(DowntimeInterval(start=prev, end=None))
    return downtime


def get_history(db: Session, server_id: str, range_key: str = "1h") -> HistoryResponse | None:
    server = db.get(Server, server_id)
    if server is None:
        return None
    delta = _RANGE_MAP.get(range_key, _RANGE_MAP["1h"])
    since = _utcnow() - delta
    now = _utcnow()
    samples = list(
        db.scalars(
            select(MetricSample)
            .where(MetricSample.server_id == server_id, MetricSample.collected_at >= since)
            .order_by(MetricSample.collected_at)
        ).all()
    )
    points = [
        HistoryPoint(
            collected_at=s.collected_at,
            cpu_percent=s.cpu_percent,
            ram_percent=_pct(s.ram_used_bytes, s.ram_total_bytes),
            disk_percent=_pct(s.disk_used_bytes, s.disk_total_bytes),
            load_1=s.load_1,
            uptime_seconds=s.uptime_seconds,
            net_rx_bytes=s.net_rx_bytes,
            net_tx_bytes=s.net_tx_bytes,
        )
        for s in samples
    ]
    return HistoryResponse(
        server_id=server_id,
        range=range_key,
        points=points,
        downtime=_compute_downtime(samples, now),
    )


def compare_servers(db: Session, server_ids: list[str], range_key: str = "24h") -> CompareResponse:
    series: list[CompareSeries] = []
    for sid in server_ids[:4]:
        history = get_history(db, sid, range_key)
        if history is None:
            continue
        server = db.get(Server, sid)
        series.append(
            CompareSeries(
                server_id=sid,
                display_name=server.display_name if server else None,
                points=history.points,
            )
        )
    return CompareResponse(range=range_key, series=series)


def purge_old_metrics(db: Session) -> int:
    cutoff = _utcnow() - timedelta(days=settings.metric_retention_days)
    result = db.execute(delete(MetricSample).where(MetricSample.collected_at < cutoff))
    db.commit()
    return int(result.rowcount or 0)
