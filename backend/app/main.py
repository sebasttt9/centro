from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from dotenv import load_dotenv
import os
import logging
import secrets
from contextlib import asynccontextmanager
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.errors import ServerErrorMiddleware
from sqlalchemy import text
from app.presentation.api.routers.asignaciones_calendario import router as asignaciones_calendario_router
from app.infrastructure.db.database import engine


# Carga el archivo .env desde la carpeta backend explícitamente
load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
logging.basicConfig(level=logging.INFO)

# Configuración para suprimir logs de SQLAlchemy
import logging
logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)

from app.presentation.api.routers import (
    agentes,
    turnos,
    turnos_excel,
    horas,
    motivos,
    dashboard,
    auth,
    importacion,
    resumen_motivo,
    acumulado_anual,
    auditoria,
    roles,
    usuarios,
    solicitudes_motivo,
    cambios_turno,
    asignaciones_calendario,
    sigade_excel,
    calendario_compartir,
)
from app.presentation.api.routers.franjas_horarias import router as franjas_horarias_router
from app.presentation.api.routers.horas_registros import router as horas_registros_router
from app.presentation.middlewares.error_handler import ErrorHandlerMiddleware
from app.settings import settings

app = FastAPI(title="Sistema de Gestión de Turnos y Horas Extras")

# Middlewares - LIFO order matters, CORS must be LAST (first to execute)
# Middleware para capturar errores detallados
class ErrorLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        try:
            response = await call_next(request)
            return response
        except Exception as exc:
            logging.exception("Unhandled server error")
            return JSONResponse(
                status_code=500,
                content={"detail": "Internal Server Error"},
            )


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        if not settings.SECURITY_HEADERS_ENABLED:
            return response

        response.headers.setdefault("X-Content-Type-Options", settings.X_CONTENT_TYPE_OPTIONS)
        response.headers.setdefault("X-Frame-Options", settings.X_FRAME_OPTIONS)
        response.headers.setdefault("Referrer-Policy", settings.REFERRER_POLICY)
        response.headers.setdefault("Permissions-Policy", settings.PERMISSIONS_POLICY)
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")

        if settings.CONTENT_SECURITY_POLICY:
            response.headers.setdefault("Content-Security-Policy", settings.CONTENT_SECURITY_POLICY)

        socket_ip = request.client.host if request.client else ""
        trust_proxy = settings.TRUST_PROXY_HEADERS and socket_ip in settings.TRUSTED_PROXY_IPS
        forwarded_proto = ""
        if trust_proxy:
            forwarded_proto = request.headers.get("X-Forwarded-Proto", "").split(",")[0].strip().lower()
        is_https = request.url.scheme == "https" or forwarded_proto == "https"
        if settings.HSTS_ENABLED and is_https:
            response.headers.setdefault("Strict-Transport-Security", settings.HSTS_VALUE)

        return response


class CSRFMiddleware(BaseHTTPMiddleware):
    SAFE_METHODS = {"GET", "HEAD", "OPTIONS", "TRACE"}

    async def dispatch(self, request, call_next):
        if not settings.CSRF_ENABLED:
            return await call_next(request)

        if request.method in self.SAFE_METHODS:
            return await call_next(request)

        path = request.url.path.rstrip("/") or "/"
        if path == "/auth/login":
            return await call_next(request)

        auth_header = request.headers.get("Authorization", "")
        if auth_header.lower().startswith("bearer "):
            return await call_next(request)

        access_cookie = request.cookies.get("access_token", "")
        if not access_cookie:
            return await call_next(request)

        csrf_cookie = request.cookies.get(settings.CSRF_COOKIE_NAME, "")
        csrf_header = request.headers.get(settings.CSRF_HEADER_NAME, "")
        if not csrf_cookie or not csrf_header or not secrets.compare_digest(csrf_cookie, csrf_header):
            return JSONResponse(
                status_code=403,
                content={"detail": "CSRF token inválido o ausente."},
            )
        return await call_next(request)

app.add_middleware(ServerErrorMiddleware)
app.add_middleware(ErrorLoggingMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(CSRFMiddleware)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.ALLOWED_HOSTS)
app.add_middleware(ErrorHandlerMiddleware)

# CORS must be last (first to execute)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ALLOW_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", settings.CSRF_HEADER_NAME],
)


def _mysql_table_exists(conn, table_name: str) -> bool:
    return int(
        conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.TABLES
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :table_name
                """
            ),
            {"table_name": table_name},
        ).scalar() or 0
    ) > 0


def _mysql_column_exists(conn, table_name: str, column_name: str) -> bool:
    return int(
        conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :table_name
                  AND COLUMN_NAME = :column_name
                """
            ),
            {"table_name": table_name, "column_name": column_name},
        ).scalar() or 0
    ) > 0


def _mysql_has_index_for_column(conn, table_name: str, column_name: str) -> bool:
    return int(
        conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.STATISTICS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :table_name
                  AND COLUMN_NAME = :column_name
                """
            ),
            {"table_name": table_name, "column_name": column_name},
        ).scalar() or 0
    ) > 0


def _mysql_ensure_index_for_column(conn, table_name: str, column_name: str, index_name: str) -> None:
    if _mysql_has_index_for_column(conn, table_name, column_name):
        return
    conn.execute(text(f"CREATE INDEX {index_name} ON {table_name} ({column_name})"))
    logging.info("Schema patch applied: index %s on %s(%s)", index_name, table_name, column_name)


def _mysql_fk_exists(conn, table_name: str, column_name: str, ref_table: str, ref_column: str = "id") -> bool:
    return int(
        conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :table_name
                  AND COLUMN_NAME = :column_name
                  AND REFERENCED_TABLE_NAME = :ref_table
                  AND REFERENCED_COLUMN_NAME = :ref_column
                """
            ),
            {
                "table_name": table_name,
                "column_name": column_name,
                "ref_table": ref_table,
                "ref_column": ref_column,
            },
        ).scalar() or 0
    ) > 0


def _mysql_unique_exists(conn, table_name: str, constraint_name: str) -> bool:
    return int(
        conn.execute(
            text(
                """
                SELECT COUNT(*)
                FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = :table_name
                  AND CONSTRAINT_NAME = :constraint_name
                  AND CONSTRAINT_TYPE = 'UNIQUE'
                """
            ),
            {"table_name": table_name, "constraint_name": constraint_name},
        ).scalar() or 0
    ) > 0


def _mysql_add_fk_if_missing(
    conn,
    table_name: str,
    column_name: str,
    ref_table: str,
    ref_column: str,
    constraint_name: str,
    on_delete: str,
    on_update: str,
) -> None:
    if _mysql_fk_exists(conn, table_name, column_name, ref_table, ref_column):
        return
    conn.execute(
        text(
            f"""
            ALTER TABLE {table_name}
            ADD CONSTRAINT {constraint_name}
            FOREIGN KEY ({column_name}) REFERENCES {ref_table}({ref_column})
            ON UPDATE {on_update}
            ON DELETE {on_delete}
            """
        )
    )
    logging.info(
        "Schema patch applied: FK %s (%s.%s -> %s.%s)",
        constraint_name,
        table_name,
        column_name,
        ref_table,
        ref_column,
    )


def ensure_sqlite_schema_bootstrap():
    """Bootstrap schema automatically for local SQLite databases."""
    try:
        if engine.dialect.name != "sqlite":
            return
        from app.infrastructure.db.init_db import init_db
        init_db()
        logging.info("SQLite bootstrap: schema verified/created with Base.metadata.create_all")
    except Exception:
        logging.exception("No se pudo inicializar esquema SQLite automáticamente")


def ensure_bootstrap_admin_user():
    """Create default ADMIN user for fresh local databases when enabled."""
    if not settings.BOOTSTRAP_ADMIN_ENABLED:
        return
    if not settings.BOOTSTRAP_ADMIN_USERNAME:
        logging.info("Bootstrap admin skipped: BOOTSTRAP_ADMIN_USERNAME is empty")
        return
    if not settings.BOOTSTRAP_ADMIN_PASSWORD:
        logging.info("Bootstrap admin skipped: BOOTSTRAP_ADMIN_PASSWORD is empty")
        return
    if not settings.BOOTSTRAP_ADMIN_NOMBRE_COMPLETO:
        logging.info("Bootstrap admin skipped: BOOTSTRAP_ADMIN_NOMBRE_COMPLETO is empty")
        return
    try:
        from datetime import datetime
        from app.infrastructure.db.database import SessionLocal
        from app.domain.models.rol import Rol
        from app.domain.models.usuario import Usuario
        from app.infrastructure.security.jwt import get_password_hash

        db = SessionLocal()
        try:
            admin_role = db.query(Rol).filter(Rol.nombre == "ADMIN").first()
            if not admin_role:
                admin_role = Rol(nombre="ADMIN")
                db.add(admin_role)
                db.flush()

            existing = db.query(Usuario).filter(Usuario.username == settings.BOOTSTRAP_ADMIN_USERNAME).first()
            if not existing:
                new_admin = Usuario(
                    username=settings.BOOTSTRAP_ADMIN_USERNAME,
                    password_hash=get_password_hash(settings.BOOTSTRAP_ADMIN_PASSWORD),
                    nombre_completo=settings.BOOTSTRAP_ADMIN_NOMBRE_COMPLETO,
                    rol_id=admin_role.id,
                    activo=True,
                    creado_en=datetime.utcnow(),
                )
                db.add(new_admin)
                db.commit()
                logging.info("Bootstrap admin created: username=%s", settings.BOOTSTRAP_ADMIN_USERNAME)
            else:
                logging.info("Bootstrap admin already exists: username=%s", settings.BOOTSTRAP_ADMIN_USERNAME)
        finally:
            db.close()
    except Exception:
        logging.exception("No se pudo crear usuario admin bootstrap")


def ensure_turnos_codigo_length():
    try:
        with engine.begin() as conn:
            if engine.dialect.name in {"mysql", "mariadb"}:
                info = conn.execute(
                    text(
                        """
                        SELECT CHARACTER_MAXIMUM_LENGTH
                        FROM INFORMATION_SCHEMA.COLUMNS
                        WHERE TABLE_SCHEMA = DATABASE()
                          AND TABLE_NAME = 'turnos'
                          AND COLUMN_NAME = 'codigo'
                        """
                    )
                ).scalar()

                if info is not None and int(info) < 20:
                    conn.execute(text("ALTER TABLE turnos MODIFY COLUMN codigo VARCHAR(20) NOT NULL"))
                    logging.info("Schema patch applied: turnos.codigo upgraded to VARCHAR(20)")
    except Exception:
        logging.exception("No se pudo validar/aplicar parche de esquema para turnos.codigo")


def ensure_horas_mensuales_time_columns():
    """Ensure legacy databases have hora_inicio/hora_fin columns in horas_mensuales."""
    try:
        with engine.begin() as conn:
            dialect = engine.dialect.name

            has_hora_inicio = False
            has_hora_fin = False
            table_exists = False

            if dialect in {"mysql", "mariadb"}:
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM INFORMATION_SCHEMA.TABLES
                        WHERE TABLE_SCHEMA = DATABASE()
                          AND TABLE_NAME = 'horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(
                    text(
                        """
                        SELECT COLUMN_NAME
                        FROM INFORMATION_SCHEMA.COLUMNS
                        WHERE TABLE_SCHEMA = DATABASE()
                          AND TABLE_NAME = 'horas_mensuales'
                          AND COLUMN_NAME IN ('hora_inicio', 'hora_fin')
                        """
                    )
                ).fetchall()
                cols = {r[0] for r in rows}
                has_hora_inicio = "hora_inicio" in cols
                has_hora_fin = "hora_fin" in cols
            elif dialect == "sqlite":
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM sqlite_master
                        WHERE type='table' AND name='horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(text("PRAGMA table_info(horas_mensuales)")).fetchall()
                cols = {r[1] for r in rows}
                has_hora_inicio = "hora_inicio" in cols
                has_hora_fin = "hora_fin" in cols
            elif dialect == "postgresql":
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM information_schema.tables
                        WHERE table_schema = 'public'
                          AND table_name = 'horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(
                    text(
                        """
                        SELECT column_name
                        FROM information_schema.columns
                        WHERE table_schema = 'public'
                          AND table_name = 'horas_mensuales'
                          AND column_name IN ('hora_inicio', 'hora_fin')
                        """
                    )
                ).fetchall()
                cols = {r[0] for r in rows}
                has_hora_inicio = "hora_inicio" in cols
                has_hora_fin = "hora_fin" in cols

            if not has_hora_inicio:
                conn.execute(text("ALTER TABLE horas_mensuales ADD COLUMN hora_inicio TIME NULL"))
                logging.info("Schema patch applied: horas_mensuales.hora_inicio")

            if not has_hora_fin:
                conn.execute(text("ALTER TABLE horas_mensuales ADD COLUMN hora_fin TIME NULL"))
                logging.info("Schema patch applied: horas_mensuales.hora_fin")
    except Exception:
        logging.exception("No se pudo validar/aplicar parche para horas_mensuales.hora_inicio/hora_fin")


def ensure_horas_mensuales_subsistencia_invalida_column():
    """Ensure legacy databases have subsistencia_invalida column in horas_mensuales."""
    try:
        with engine.begin() as conn:
            dialect = engine.dialect.name
            has_col = False
            table_exists = False

            if dialect in {"mysql", "mariadb"}:
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM INFORMATION_SCHEMA.TABLES
                        WHERE TABLE_SCHEMA = DATABASE()
                          AND TABLE_NAME = 'horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(
                    text(
                        """
                        SELECT COLUMN_NAME
                        FROM INFORMATION_SCHEMA.COLUMNS
                        WHERE TABLE_SCHEMA = DATABASE()
                          AND TABLE_NAME = 'horas_mensuales'
                          AND COLUMN_NAME = 'subsistencia_invalida'
                        """
                    )
                ).fetchall()
                has_col = any((r[0] == "subsistencia_invalida") for r in rows)
            elif dialect == "sqlite":
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM sqlite_master
                        WHERE type='table' AND name='horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(text("PRAGMA table_info(horas_mensuales)")).fetchall()
                has_col = any((r[1] == "subsistencia_invalida") for r in rows)
            elif dialect == "postgresql":
                table_exists = conn.execute(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM information_schema.tables
                        WHERE table_schema = 'public'
                          AND table_name = 'horas_mensuales'
                        """
                    )
                ).scalar() > 0
                if not table_exists:
                    logging.info("Schema patch skipped: horas_mensuales table does not exist yet")
                    return
                rows = conn.execute(
                    text(
                        """
                        SELECT column_name
                        FROM information_schema.columns
                        WHERE table_schema = 'public'
                          AND table_name = 'horas_mensuales'
                          AND column_name = 'subsistencia_invalida'
                        """
                    )
                ).fetchall()
                has_col = any((r[0] == "subsistencia_invalida") for r in rows)

            if not has_col:
                conn.execute(
                    text(
                        "ALTER TABLE horas_mensuales "
                        "ADD COLUMN subsistencia_invalida BOOLEAN NOT NULL DEFAULT FALSE"
                    )
                )
                logging.info("Schema patch applied: horas_mensuales.subsistencia_invalida")
    except Exception:
        logging.exception("No se pudo validar/aplicar parche para horas_mensuales.subsistencia_invalida")


def ensure_horas_registros_table():
    """Ensure `horas` table exists and has FK/indexes expected by horas-registros router."""
    try:
        import app.infrastructure.db.models  # noqa: F401
        from app.infrastructure.db.database import Base
        from app.domain.models.hora import Hora

        Base.metadata.create_all(bind=engine, tables=[Hora.__table__], checkfirst=True)

        if engine.dialect.name in {"mysql", "mariadb"}:
            with engine.begin() as conn:
                if not _mysql_table_exists(conn, "horas"):
                    return
                _mysql_ensure_index_for_column(conn, "horas", "agente_id", "ix_horas_agente_id")
                _mysql_ensure_index_for_column(conn, "horas", "fecha", "ix_horas_fecha")
                conn.execute(
                    text(
                        """
                        DELETE h
                        FROM horas h
                        LEFT JOIN agentes a ON a.id = h.agente_id
                        WHERE h.agente_id IS NOT NULL
                          AND a.id IS NULL
                        """
                    )
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="horas",
                    column_name="agente_id",
                    ref_table="agentes",
                    ref_column="id",
                    constraint_name="fk_horas_agente",
                    on_delete="CASCADE",
                    on_update="CASCADE",
                )
    except Exception:
        logging.exception("No se pudo validar/crear tabla horas")


def ensure_resumen_motivo_schema():
    """Align resumen_motivo table shape with ORM/schema expectations."""
    try:
        if engine.dialect.name not in {"mysql", "mariadb"}:
            return

        with engine.begin() as conn:
            if not _mysql_table_exists(conn, "resumen_motivo"):
                conn.execute(
                    text(
                        """
                        CREATE TABLE resumen_motivo (
                            id INT AUTO_INCREMENT PRIMARY KEY,
                            agente_id INT NOT NULL,
                            anio INT NOT NULL,
                            mes INT NOT NULL,
                            motivo_id INT NOT NULL,
                            horas DECIMAL(5,2) NOT NULL DEFAULT 0,
                            costo DECIMAL(10,2) NOT NULL DEFAULT 0,
                            creado_en TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
                            CONSTRAINT _agente_mes_motivo_uc UNIQUE (agente_id, anio, mes, motivo_id)
                        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                        """
                    )
                )
                logging.info("Schema patch applied: created resumen_motivo table")

            if not _mysql_column_exists(conn, "resumen_motivo", "mes"):
                conn.execute(text("ALTER TABLE resumen_motivo ADD COLUMN mes INT NULL"))
                logging.info("Schema patch applied: resumen_motivo.mes")
            if not _mysql_column_exists(conn, "resumen_motivo", "motivo_id"):
                conn.execute(text("ALTER TABLE resumen_motivo ADD COLUMN motivo_id INT NULL"))
                logging.info("Schema patch applied: resumen_motivo.motivo_id")
            if not _mysql_column_exists(conn, "resumen_motivo", "horas"):
                conn.execute(text("ALTER TABLE resumen_motivo ADD COLUMN horas DECIMAL(5,2) NULL DEFAULT 0"))
                logging.info("Schema patch applied: resumen_motivo.horas")
            if not _mysql_column_exists(conn, "resumen_motivo", "costo"):
                conn.execute(text("ALTER TABLE resumen_motivo ADD COLUMN costo DECIMAL(10,2) NULL DEFAULT 0"))
                logging.info("Schema patch applied: resumen_motivo.costo")

            conn.execute(text("DELETE FROM resumen_motivo WHERE agente_id IS NULL OR anio IS NULL"))
            conn.execute(text("UPDATE resumen_motivo SET mes = 1 WHERE mes IS NULL"))
            conn.execute(text("UPDATE resumen_motivo SET horas = 0 WHERE horas IS NULL"))
            conn.execute(text("UPDATE resumen_motivo SET costo = 0 WHERE costo IS NULL"))

            motivo_default = conn.execute(text("SELECT id FROM motivos ORDER BY id LIMIT 1")).scalar()
            if motivo_default is not None:
                conn.execute(
                    text("UPDATE resumen_motivo SET motivo_id = :motivo_id WHERE motivo_id IS NULL"),
                    {"motivo_id": int(motivo_default)},
                )

            conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN agente_id INT NOT NULL"))
            conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN anio INT NOT NULL"))
            conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN mes INT NOT NULL"))
            conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN horas DECIMAL(5,2) NOT NULL DEFAULT 0"))
            conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN costo DECIMAL(10,2) NOT NULL DEFAULT 0"))

            motivos_nulos = int(conn.execute(text("SELECT COUNT(*) FROM resumen_motivo WHERE motivo_id IS NULL")).scalar() or 0)
            if motivos_nulos == 0:
                conn.execute(text("ALTER TABLE resumen_motivo MODIFY COLUMN motivo_id INT NOT NULL"))
            else:
                logging.warning(
                    "resumen_motivo contiene %d fila(s) sin motivo_id; se omite NOT NULL/FK hasta depurarlas",
                    motivos_nulos,
                )

            conn.execute(text("DROP TEMPORARY TABLE IF EXISTS tmp_resumen_motivo_keep"))
            conn.execute(
                text(
                    """
                    CREATE TEMPORARY TABLE tmp_resumen_motivo_keep
                    SELECT
                        MIN(id) AS keep_id,
                        agente_id,
                        anio,
                        mes,
                        motivo_id,
                        SUM(COALESCE(horas, 0)) AS horas_sum,
                        SUM(COALESCE(costo, 0)) AS costo_sum
                    FROM resumen_motivo
                    GROUP BY agente_id, anio, mes, motivo_id
                    """
                )
            )
            conn.execute(
                text(
                    """
                    UPDATE resumen_motivo r
                    JOIN tmp_resumen_motivo_keep t ON t.keep_id = r.id
                    SET r.horas = t.horas_sum,
                        r.costo = t.costo_sum
                    """
                )
            )
            conn.execute(
                text(
                    """
                    DELETE r
                    FROM resumen_motivo r
                    LEFT JOIN tmp_resumen_motivo_keep t ON t.keep_id = r.id
                    WHERE t.keep_id IS NULL
                    """
                )
            )
            conn.execute(text("DROP TEMPORARY TABLE IF EXISTS tmp_resumen_motivo_keep"))

            _mysql_ensure_index_for_column(conn, "resumen_motivo", "agente_id", "ix_resumen_motivo_agente_id")
            _mysql_ensure_index_for_column(conn, "resumen_motivo", "motivo_id", "ix_resumen_motivo_motivo_id")

            if motivos_nulos == 0 and not _mysql_unique_exists(conn, "resumen_motivo", "_agente_mes_motivo_uc"):
                conn.execute(
                    text(
                        """
                        ALTER TABLE resumen_motivo
                        ADD CONSTRAINT _agente_mes_motivo_uc
                        UNIQUE (agente_id, anio, mes, motivo_id)
                        """
                    )
                )
                logging.info("Schema patch applied: UNIQUE _agente_mes_motivo_uc")
    except Exception:
        logging.exception("No se pudo normalizar esquema de resumen_motivo")


def ensure_missing_foreign_keys():
    """Create missing FK constraints in legacy MySQL/MariaDB databases."""
    try:
        if engine.dialect.name not in {"mysql", "mariadb"}:
            return

        with engine.begin() as conn:
            if _mysql_table_exists(conn, "horas_mensuales"):
                _mysql_ensure_index_for_column(conn, "horas_mensuales", "agente_id", "ix_horas_mensuales_agente_id")
                _mysql_ensure_index_for_column(conn, "horas_mensuales", "turno_id", "ix_horas_mensuales_turno_id")
                _mysql_ensure_index_for_column(conn, "horas_mensuales", "motivo_id", "ix_horas_mensuales_motivo_id")

                conn.execute(
                    text(
                        """
                        DELETE hm
                        FROM horas_mensuales hm
                        LEFT JOIN agentes a ON a.id = hm.agente_id
                        WHERE hm.agente_id IS NOT NULL
                          AND a.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE horas_mensuales hm
                        LEFT JOIN turnos t ON t.id = hm.turno_id
                        SET hm.turno_id = NULL
                        WHERE hm.turno_id IS NOT NULL
                          AND t.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE horas_mensuales hm
                        LEFT JOIN motivos m ON m.id = hm.motivo_id
                        SET hm.motivo_id = NULL
                        WHERE hm.motivo_id IS NOT NULL
                          AND m.id IS NULL
                        """
                    )
                )

                _mysql_add_fk_if_missing(
                    conn,
                    table_name="horas_mensuales",
                    column_name="agente_id",
                    ref_table="agentes",
                    ref_column="id",
                    constraint_name="fk_horas_mensuales_agente",
                    on_delete="CASCADE",
                    on_update="CASCADE",
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="horas_mensuales",
                    column_name="turno_id",
                    ref_table="turnos",
                    ref_column="id",
                    constraint_name="fk_horas_mensuales_turno",
                    on_delete="SET NULL",
                    on_update="CASCADE",
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="horas_mensuales",
                    column_name="motivo_id",
                    ref_table="motivos",
                    ref_column="id",
                    constraint_name="fk_horas_mensuales_motivo",
                    on_delete="SET NULL",
                    on_update="CASCADE",
                )

            if _mysql_table_exists(conn, "resumen_motivo"):
                _mysql_ensure_index_for_column(conn, "resumen_motivo", "agente_id", "ix_resumen_motivo_agente_id")
                _mysql_ensure_index_for_column(conn, "resumen_motivo", "motivo_id", "ix_resumen_motivo_motivo_id")

                conn.execute(
                    text(
                        """
                        DELETE r
                        FROM resumen_motivo r
                        LEFT JOIN agentes a ON a.id = r.agente_id
                        WHERE r.agente_id IS NOT NULL
                          AND a.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        DELETE r
                        FROM resumen_motivo r
                        LEFT JOIN motivos m ON m.id = r.motivo_id
                        WHERE r.motivo_id IS NOT NULL
                          AND m.id IS NULL
                        """
                    )
                )

                _mysql_add_fk_if_missing(
                    conn,
                    table_name="resumen_motivo",
                    column_name="agente_id",
                    ref_table="agentes",
                    ref_column="id",
                    constraint_name="fk_resumen_motivo_agente",
                    on_delete="CASCADE",
                    on_update="CASCADE",
                )
                motivo_nulls = int(conn.execute(text("SELECT COUNT(*) FROM resumen_motivo WHERE motivo_id IS NULL")).scalar() or 0)
                if motivo_nulls == 0:
                    _mysql_add_fk_if_missing(
                        conn,
                        table_name="resumen_motivo",
                        column_name="motivo_id",
                        ref_table="motivos",
                        ref_column="id",
                        constraint_name="fk_resumen_motivo_motivo",
                        on_delete="RESTRICT",
                        on_update="CASCADE",
                    )

            if _mysql_table_exists(conn, "solicitudes_motivo"):
                _mysql_ensure_index_for_column(conn, "solicitudes_motivo", "agente_id", "ix_solicitudes_motivo_agente_id")
                _mysql_ensure_index_for_column(conn, "solicitudes_motivo", "agente_cambio_id", "ix_solicitudes_motivo_agente_cambio_id")
                _mysql_ensure_index_for_column(conn, "solicitudes_motivo", "turno_id", "ix_solicitudes_motivo_turno_id")
                _mysql_ensure_index_for_column(conn, "solicitudes_motivo", "motivo_id", "ix_solicitudes_motivo_motivo_id")

                conn.execute(
                    text(
                        """
                        DELETE s
                        FROM solicitudes_motivo s
                        LEFT JOIN agentes a ON a.id = s.agente_id
                        WHERE s.agente_id IS NOT NULL
                          AND a.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE solicitudes_motivo s
                        LEFT JOIN agentes a ON a.id = s.agente_cambio_id
                        SET s.agente_cambio_id = NULL
                        WHERE s.agente_cambio_id IS NOT NULL
                          AND a.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE solicitudes_motivo s
                        LEFT JOIN turnos t ON t.id = s.turno_id
                        SET s.turno_id = NULL
                        WHERE s.turno_id IS NOT NULL
                          AND t.id IS NULL
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        UPDATE solicitudes_motivo s
                        LEFT JOIN motivos m ON m.id = s.motivo_id
                        SET s.motivo_id = NULL
                        WHERE s.motivo_id IS NOT NULL
                          AND m.id IS NULL
                        """
                    )
                )

                _mysql_add_fk_if_missing(
                    conn,
                    table_name="solicitudes_motivo",
                    column_name="agente_id",
                    ref_table="agentes",
                    ref_column="id",
                    constraint_name="fk_solicitudes_motivo_agente",
                    on_delete="CASCADE",
                    on_update="CASCADE",
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="solicitudes_motivo",
                    column_name="agente_cambio_id",
                    ref_table="agentes",
                    ref_column="id",
                    constraint_name="fk_solicitudes_motivo_agente_cambio",
                    on_delete="SET NULL",
                    on_update="CASCADE",
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="solicitudes_motivo",
                    column_name="turno_id",
                    ref_table="turnos",
                    ref_column="id",
                    constraint_name="fk_solicitudes_motivo_turno",
                    on_delete="SET NULL",
                    on_update="CASCADE",
                )
                _mysql_add_fk_if_missing(
                    conn,
                    table_name="solicitudes_motivo",
                    column_name="motivo_id",
                    ref_table="motivos",
                    ref_column="id",
                    constraint_name="fk_solicitudes_motivo_motivo",
                    on_delete="SET NULL",
                    on_update="CASCADE",
                )
    except Exception:
        logging.exception("No se pudieron aplicar FKs faltantes")


def ensure_franjas_horarias():
    """Create franjas_horarias table on first run and optionally seed initial rows."""
    from app.domain.models.franja_horaria import FranjaHoraria
    from app.infrastructure.db.database import Base
    try:
        Base.metadata.create_all(bind=engine, tables=[FranjaHoraria.__table__], checkfirst=True)
        with engine.begin() as conn:
            count = conn.execute(text("SELECT COUNT(*) FROM franjas_horarias")).scalar()
            if count == 0 and settings.FRANJAS_SEED_ON_STARTUP:
                _SEED = [
                    ("06H30–08H00", "06:30:00", "08:00:00", 1),
                    ("08H00–09H00", "08:00:00", "09:00:00", 2),
                    ("09H00–14H30", "09:00:00", "14:30:00", 3),
                    ("14H30–16H00", "14:30:00", "16:00:00", 4),
                    ("16H00–17H00", "16:00:00", "17:00:00", 5),
                    ("17H00–22H30", "17:00:00", "22:30:00", 6),
                    ("22H30–06H30", "22:30:00", "06:30:00", 7),
                ]
                for nombre, hi, hf, orden in _SEED:
                    conn.execute(
                        text(
                            "INSERT INTO franjas_horarias (nombre, hora_inicio, hora_fin, orden, activo) "
                            "VALUES (:nombre, :hi, :hf, :orden, :activo)"
                        ),
                        {"nombre": nombre, "hi": hi, "hf": hf, "orden": orden, "activo": True},
                    )
                logging.info("franjas_horarias: tabla creada y sembrada con %d registros", len(_SEED))
            elif count == 0:
                logging.info("franjas_horarias: tabla creada sin seed (FRANJAS_SEED_ON_STARTUP=false)")
    except Exception:
        logging.exception("No se pudo inicializar franjas_horarias")


def ensure_correo_tables():
    """Create email recipients/history tables on startup if missing."""
    from app.domain.models.destinatario_correo import DestinatarioCorreo
    from app.domain.models.historial_correo import HistorialCorreo
    from app.infrastructure.db.database import Base
    try:
        Base.metadata.create_all(
            bind=engine,
            tables=[DestinatarioCorreo.__table__, HistorialCorreo.__table__],
            checkfirst=True,
        )
    except Exception:
        logging.exception("No se pudo inicializar tablas de correo")


def _run_startup_tasks() -> None:
    ensure_sqlite_schema_bootstrap()
    ensure_horas_registros_table()
    ensure_resumen_motivo_schema()
    ensure_missing_foreign_keys()
    ensure_bootstrap_admin_user()
    ensure_turnos_codigo_length()
    ensure_horas_mensuales_time_columns()
    ensure_horas_mensuales_subsistencia_invalida_column()
    ensure_franjas_horarias()
    ensure_correo_tables()


@asynccontextmanager
async def app_lifespan(_app: FastAPI):
    _run_startup_tasks()
    yield


app.router.lifespan_context = app_lifespan


# Habilitar el registro detallado de errores
import logging
logging.basicConfig(level=logging.INFO)

# Routers
app.include_router(auth)
app.include_router(agentes)
app.include_router(turnos)
if settings.ENABLE_TURNOS_EXCEL_ENDPOINTS:
    app.include_router(turnos_excel)
else:
    logging.info("turnos-excel router disabled (ENABLE_TURNOS_EXCEL_ENDPOINTS=false)")
app.include_router(horas)
app.include_router(horas_registros_router)
app.include_router(motivos)
app.include_router(dashboard)
app.include_router(importacion)
app.include_router(resumen_motivo)
app.include_router(acumulado_anual)
app.include_router(auditoria)
app.include_router(roles)
app.include_router(usuarios)
app.include_router(solicitudes_motivo)
app.include_router(cambios_turno)
if settings.ENABLE_SIGADE_EXCEL_ENDPOINTS:
    app.include_router(sigade_excel)
else:
    logging.info("sigade-excel router disabled (ENABLE_SIGADE_EXCEL_ENDPOINTS=false)")
app.include_router(calendario_compartir)
app.include_router(asignaciones_calendario_router)
app.include_router(franjas_horarias_router)
