from datetime import datetime

from sqlalchemy import DateTime, Float, BigInteger, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class Server(Base):
    __tablename__ = "servers"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    hostname: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cpu_model: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cpu_cores_physical: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cpu_cores_logical: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cpu_freq_mhz: Mapped[float | None] = mapped_column(Float, nullable=True)
    os_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class MetricSample(Base):
    __tablename__ = "metric_samples"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    server_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    collected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    cpu_percent: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    ram_used_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    ram_total_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    disk_used_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    disk_total_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    load_1: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    load_5: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    load_15: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    uptime_seconds: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    net_rx_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    net_tx_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    disks: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    extra: Mapped[dict | None] = mapped_column(JSONB, nullable=True)


class AlertState(Base):
    """Tracks last alert time per server+kind for cooldown."""

    __tablename__ = "alert_states"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    server_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    last_alerted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_message: Mapped[str | None] = mapped_column(Text, nullable=True)
