"""Migration: Add hora_inicio/hora_fin to horas_mensuales."""
from sqlalchemy import text


def migrate(conn):
    conn.execute(
        text(
            "ALTER TABLE horas_mensuales "
            "ADD COLUMN hora_inicio TIME NULL, "
            "ADD COLUMN hora_fin TIME NULL"
        )
    )


def rollback(conn):
    conn.execute(
        text(
            "ALTER TABLE horas_mensuales "
            "DROP COLUMN hora_inicio, "
            "DROP COLUMN hora_fin"
        )
    )
