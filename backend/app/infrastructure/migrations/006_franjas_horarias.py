"""
Migration 006 – franjas_horarias

Creates the franjas_horarias table.
"""
from alembic import op
import sqlalchemy as sa


def upgrade():
    op.create_table(
        "franjas_horarias",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("nombre", sa.String(length=80), nullable=False),
        sa.Column("hora_inicio", sa.Time(), nullable=False),
        sa.Column("hora_fin", sa.Time(), nullable=False),
        sa.Column("orden", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_franjas_horarias_id", "franjas_horarias", ["id"])


def downgrade():
    op.drop_index("ix_franjas_horarias_id", table_name="franjas_horarias")
    op.drop_table("franjas_horarias")
