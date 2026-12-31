from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DiskMetric(BaseModel):
    mount: str
    label: str | None = Field(default=None, max_length=64)
    available_bytes: int | None = Field(default=None, ge=0)
    used_bytes: int = Field(ge=0)
    total_bytes: int = Field(ge=0)


class ContainerInfo(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = ""
    name: str = ""
    image: str = ""
    state: str = ""
    status: str = ""
    started_at: str | None = None
    created: int | None = None
    ports: list[str] = Field(default_factory=list)
    cpu_percent: float | None = None
    mem_used_bytes: int | None = None
    mem_limit_bytes: int | None = None
    mem_percent: float | None = None
    net_rx_bytes: int | None = None
    net_tx_bytes: int | None = None
    block_read_bytes: int | None = None
    block_write_bytes: int | None = None
    pids: int | None = None
    restart_count: int | None = None
    can_logs: bool = Field(default=False, strict=True)
    can_restart: bool = Field(default=False, strict=True)


class TemperatureReading(BaseModel):
    label: str
    celsius: float


class GpuInfo(BaseModel):
    name: str
    util_percent: float | None = None
    mem_used_mb: float | None = None
    mem_total_mb: float | None = None
    temp_c: float | None = None


class NetInterface(BaseModel):
    name: str
    rx_bytes: int = 0
    tx_bytes: int = 0


class HardwareInfo(BaseModel):
    cpu_model: str | None = None
    cpu_cores_physical: int | None = None
    cpu_cores_logical: int | None = None
    cpu_freq_mhz: float | None = None
    os_name: str | None = None
    ram_total_bytes: int | None = None
    disk_total_bytes: int | None = None


class HostExtras(BaseModel):
    docker_available: bool | None = None
    temperatures: list[TemperatureReading] = Field(default_factory=list)
    gpus: list[GpuInfo] = Field(default_factory=list)
    net_interfaces: list[NetInterface] = Field(default_factory=list)


class IngestPayload(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    server_id: str = Field(min_length=1, max_length=128)
    hostname: str = Field(min_length=1, max_length=255)
    display_name: str | None = None
    collected_at: datetime | None = None
    cpu_percent: float = Field(default=0, ge=0, le=100)
    ram_used_bytes: int = Field(default=0, ge=0, le=2**63-1)
    ram_total_bytes: int = Field(default=0, ge=0, le=2**63-1)
    disk_used_bytes: int = Field(default=0, ge=0, le=2**63-1)
    disk_total_bytes: int = Field(default=0, ge=0, le=2**63-1)
    load_1: float = 0.0
    load_5: float = 0.0
    load_15: float = 0.0
    uptime_seconds: int = Field(default=0, ge=0, le=2**63-1)
    net_rx_bytes: int = Field(default=0, ge=0, le=2**63-1)
    net_tx_bytes: int = Field(default=0, ge=0, le=2**63-1)
    disks: list[DiskMetric] = Field(default_factory=list)
    cpu_model: str | None = None
    cpu_cores_physical: int | None = None
    cpu_cores_logical: int | None = None
    cpu_freq_mhz: float | None = None
    os_name: str | None = None
    docker_available: bool | None = None
    containers: list[ContainerInfo] = Field(default_factory=list)
    temperatures: list[TemperatureReading] = Field(default_factory=list)
    gpus: list[GpuInfo] = Field(default_factory=list)
    net_interfaces: list[NetInterface] = Field(default_factory=list)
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
    operations_online: bool = False
    ssh_target: str | None = None
    hostname: str
    display_name: str | None
    online: bool
    last_seen_at: datetime | None
    hardware: HardwareInfo | None = None
    containers: list[ContainerInfo] = Field(default_factory=list)
    host_extras: HostExtras | None = None
    container_count: int = 0
    container_running: int = 0
    latest: MetricSnapshot | None = None


class ServerDetail(ServerSummary):
    pass


class DowntimeInterval(BaseModel):
    start: datetime
    end: datetime | None = None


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
    downtime: list[DowntimeInterval] = Field(default_factory=list)


class CompareSeries(BaseModel):
    server_id: str
    display_name: str | None = None
    points: list[HistoryPoint]


class CompareResponse(BaseModel):
    range: str
    series: list[CompareSeries]


class AlertEventOut(BaseModel):
    id: int
    server_id: str | None
    kind: str
    message: str
    created_at: datetime


class ServiceCheckLatest(BaseModel):
    id: int
    name: str
    url: str
    interval_seconds: int
    enabled: bool
    ok: bool | None = None
    status_code: int | None = None
    latency_ms: float | None = None
    error: str | None = None
    checked_at: datetime | None = None
