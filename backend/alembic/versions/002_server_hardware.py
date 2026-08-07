"""Add hardware inventory fields to servers

Revision ID: 002
Revises: 001
Create Date: 2026-08-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("servers", sa.Column("cpu_model", sa.String(length=255), nullable=True))
    op.add_column("servers", sa.Column("cpu_cores_physical", sa.Integer(), nullable=True))
    op.add_column("servers", sa.Column("cpu_cores_logical", sa.Integer(), nullable=True))
    op.add_column("servers", sa.Column("cpu_freq_mhz", sa.Float(), nullable=True))
    op.add_column("servers", sa.Column("os_name", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("servers", "os_name")
    op.drop_column("servers", "cpu_freq_mhz")
    op.drop_column("servers", "cpu_cores_logical")
    op.drop_column("servers", "cpu_cores_physical")
    op.drop_column("servers", "cpu_model")
