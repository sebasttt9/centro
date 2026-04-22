from alembic import op
import sqlalchemy as sa


def _drop_unique_constraint_if_exists(table_name: str, constraint_name: str):
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    uniques = inspector.get_unique_constraints(table_name)
    if any(u.get("name") == constraint_name for u in uniques):
        op.drop_constraint(constraint_name, table_name, type_="unique")


def upgrade():
    op.add_column(
        "agentes",
        sa.Column(
            "calendarios_habilitados",
            sa.String(length=255),
            nullable=False,
            server_default="sobretiempos",
        ),
    )

    op.add_column(
        "turnos",
        sa.Column(
            "modulo_calendario",
            sa.String(length=50),
            nullable=False,
            server_default="sobretiempos",
        ),
    )

    op.add_column(
        "horas_mensuales",
        sa.Column(
            "modulo_calendario",
            sa.String(length=50),
            nullable=False,
            server_default="sobretiempos",
        ),
    )

    op.add_column(
        "solicitudes_motivo",
        sa.Column(
            "modulo_calendario",
            sa.String(length=50),
            nullable=False,
            server_default="sobretiempos",
        ),
    )

    _drop_unique_constraint_if_exists("horas_mensuales", "_agente_fecha_uc")
    _drop_unique_constraint_if_exists("horas_mensuales", "_agente_fecha_modulo_uc")
    op.create_unique_constraint(
        "_agente_fecha_modulo_uc",
        "horas_mensuales",
        ["agente_id", "anio", "mes", "dia", "modulo_calendario"],
    )


def downgrade():
    _drop_unique_constraint_if_exists("horas_mensuales", "_agente_fecha_modulo_uc")
    op.create_unique_constraint(
        "_agente_fecha_uc",
        "horas_mensuales",
        ["agente_id", "anio", "mes", "dia"],
    )

    op.drop_column("solicitudes_motivo", "modulo_calendario")
    op.drop_column("horas_mensuales", "modulo_calendario")
    op.drop_column("turnos", "modulo_calendario")
    op.drop_column("agentes", "calendarios_habilitados")
