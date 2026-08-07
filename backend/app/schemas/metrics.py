from datetime import datetime

from pydantic import BaseModel, Field


class DiskMetric(BaseModel):
    mount: str
    used_bytes: int
    total_bytes: int


class HardwareInfo(BaseModel):
    cpu_model: str | None = None
    cpu_cores_physical: int | None = None
    cpu_cores_logical: int | None = None
    cpu_freq_mhz: float | None = None
    os_name: str | None = None
    ram_total_bytes: int | None = None
    disk_total_bytes: int | None = None


class IngestPayload(BaseModel):
    server_id: str = Field(min_length=1, max_length=128)
    hostname: str = Field(min_length=1, max_length=255)
    display_name: str | None = None
    collected_at: datetime | None = None
    cpu_percent: float = 0.0
    ram_used_bytes: int = 0
    ram_total_bytes: int = 0
    disk_used_bytes: int = 0
    disk_total_bytes: int = 0
    load_1: float = 0.0
    load_5: float = 0.0
    load_15: float = 0.0
    uptime_seconds: int = 0
    net_rx_bytes: int = 0
    net_tx_bytes: int = 0
    disks: list[DiskMetric] = Field(default_factory=list)
    cpu_model: str | None = None
    cpu_cores_physical: int | None = None
    cpu_cores_logical: int | None = None
    cpu_freq_mhz: float | None = None
    os_name: str | None = None
    extra: dict | None = None


class MetricSnapshot(BaseModel):
    collected_at: datetime
    cpu_percent: float
    ram_used_bytes: int
    ram_total_bytes: int
    ram_percent: float
    disk_used_bytes: int
    disk_total_bytes: int
    disk_percent: float
    load_1: float
    load_5: float
    load_15: float
    uptime_seconds: int
    net_rx_bytes: int
    net_tx_bytes: int
    disks: list[DiskMetric] = Field(default_factory=list)


class ServerSummary(BaseModel):
    id: str
    hostname: str
    display_name: str | None
    online: bool
    last_seen_at: datetime | None
    hardware: HardwareInfo | None = None
    latest: MetricSnapshot | None = None


class ServerDetail(ServerSummary):
    pass


class HistoryPoint(BaseModel):
    collected_at: datetime
    cpu_percent: float
    ram_percent: float
    disk_percent: float
    load_1: float
    uptime_seconds: int
    net_rx_bytes: int
    net_tx_bytes: int


class HistoryResponse(BaseModel):
    server_id: str
    range: str
    points: list[HistoryPoint]
