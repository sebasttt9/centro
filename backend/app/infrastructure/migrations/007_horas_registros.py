"""Migration: Crear tabla de horas registros"""
from sqlalchemy import text


def migrate(conn):
    """Crear tabla horas para registrar horas trabajadas."""
    conn.execute(
        text("""
            CREATE TABLE IF NOT EXISTS horas (
                id INT PRIMARY KEY AUTO_INCREMENT,
                agente_id INT NOT NULL,
                fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                horas_trabajadas FLOAT NOT NULL,
                tipo_hora VARCHAR(50) NOT NULL DEFAULT 'normal',
                descripcion TEXT,
                creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (agente_id) REFERENCES agentes(id) ON DELETE CASCADE,
                INDEX idx_agente_id (agente_id),
                INDEX idx_fecha (fecha)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        """)
    )


def rollback(conn):
    """Eliminar tabla horas."""
    conn.execute(text("DROP TABLE IF EXISTS horas"))
