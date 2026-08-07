"""Feature pack: containers, host extras, alerts, service checks

Revision ID: 003
Revises: 002
Create Date: 2026-08-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "003"
down_revision: Union[str, None] = "002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("servers", sa.Column("containers", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("servers", sa.Column("host_extras", postgresql.JSONB(astext_type=sa.Text()), nullable=True))

    op.create_table(
        "alert_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("server_id", sa.String(length=128), nullable=True),
        sa.Column("kind", sa.String(length=64), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alert_events_server_id", "alert_events", ["server_id"])
    op.create_index("ix_alert_events_kind", "alert_events", ["kind"])
    op.create_index("ix_alert_events_created_at", "alert_events", ["created_at"])

    op.create_table(
        "service_checks",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("url", sa.String(length=1024), nullable=False),
        sa.Column("interval_seconds", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )

    op.create_table(
        "service_check_results",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("check_id", sa.Integer(), nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=True),
        sa.Column("latency_ms", sa.Float(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_service_check_results_check_id", "service_check_results", ["check_id"])
    op.create_index("ix_service_check_results_checked_at", "service_check_results", ["checked_at"])


def downgrade() -> None:
    op.drop_index("ix_service_check_results_checked_at", table_name="service_check_results")
    op.drop_index("ix_service_check_results_check_id", table_name="service_check_results")
    op.drop_table("service_check_results")
    op.drop_table("service_checks")
    op.drop_index("ix_alert_events_created_at", table_name="alert_events")
    op.drop_index("ix_alert_events_kind", table_name="alert_events")
    op.drop_index("ix_alert_events_server_id", table_name="alert_events")
    op.drop_table("alert_events")
    op.drop_column("servers", "host_extras")
    op.drop_column("servers", "containers")
