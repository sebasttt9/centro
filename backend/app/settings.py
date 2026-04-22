import os

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(__file__), '../.env'))


def _env_or_file(name: str, default: str = "") -> str:
    direct = os.getenv(name, "").strip()
    if direct:
        return direct
    file_path = os.getenv(f"{name}_FILE", "").strip()
    if file_path and os.path.exists(file_path):
        with open(file_path, "r", encoding="utf-8") as handle:
            return handle.read().strip()
    return default


class Settings:
    APP_ENV: str = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    DB_URL: str = _env_or_file("DATABASE_URL", "")
    JWT_SECRET: str = _env_or_file("JWT_SECRET", "")
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24
    SQLALCHEMY_ECHO: bool = os.getenv("SQLALCHEMY_ECHO", "false").strip().lower() in {"1", "true", "yes", "on"}
    SESSION_COOKIE_HTTPONLY: bool = os.getenv("SESSION_COOKIE_HTTPONLY", "true").strip().lower() == "true"
    SESSION_COOKIE_SECURE: bool = os.getenv(
        "SESSION_COOKIE_SECURE",
        "true" if APP_ENV == "production" else "false"
    ).strip().lower() == "true"
    SESSION_COOKIE_SAMESITE: str = os.getenv("SESSION_COOKIE_SAMESITE", "lax")
    CSRF_ENABLED: bool = os.getenv(
        "CSRF_ENABLED",
        "false" if APP_ENV in {"development", "local", "test"} else "true",
    ).strip().lower() in {"1", "true", "yes", "on"}
    CSRF_COOKIE_NAME: str = os.getenv("CSRF_COOKIE_NAME", "csrf_token").strip() or "csrf_token"
    CSRF_HEADER_NAME: str = os.getenv("CSRF_HEADER_NAME", "X-CSRF-Token").strip() or "X-CSRF-Token"
    CSRF_COOKIE_SECURE: bool = os.getenv(
        "CSRF_COOKIE_SECURE",
        "true" if APP_ENV == "production" else str(SESSION_COOKIE_SECURE).lower(),
    ).strip().lower() in {"1", "true", "yes", "on"}
    SECURITY_HEADERS_ENABLED: bool = os.getenv("SECURITY_HEADERS_ENABLED", "true").strip().lower() in {"1", "true", "yes", "on"}
    X_FRAME_OPTIONS: str = os.getenv("X_FRAME_OPTIONS", "SAMEORIGIN")
    X_CONTENT_TYPE_OPTIONS: str = "nosniff"
    REFERRER_POLICY: str = os.getenv("REFERRER_POLICY", "strict-origin-when-cross-origin")
    PERMISSIONS_POLICY: str = os.getenv("PERMISSIONS_POLICY", "geolocation=(), microphone=(), camera=()")
    CONTENT_SECURITY_POLICY: str = os.getenv(
        "CONTENT_SECURITY_POLICY",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
        "frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
    )
    HSTS_ENABLED: bool = os.getenv(
        "HSTS_ENABLED",
        "true" if APP_ENV == "production" else "false"
    ).strip().lower() in {"1", "true", "yes", "on"}
    HSTS_VALUE: str = os.getenv("HSTS_VALUE", "max-age=31536000; includeSubDomains")
    CORS_ALLOW_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ALLOW_ORIGINS",
            "http://localhost:4200,http://127.0.0.1:4200,http://localhost:4201,http://127.0.0.1:4201"
        ).split(",")
        if origin.strip()
    ]
    ALLOWED_HOSTS: list[str] = [
        host.strip()
        for host in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
        if host.strip()
    ]
    COSTO_HORA: float = 6.74
    META_ANUAL_DEFAULT_HORAS: float = float(os.getenv("META_ANUAL_DEFAULT_HORAS", "2500"))
    HORAS_SEMANALES_DEFAULT: float = float(os.getenv("HORAS_SEMANALES_DEFAULT", "340"))
    SUBSISTENCIA_VALOR_POR_TURNO: float = float(os.getenv("SUBSISTENCIA_VALOR_POR_TURNO", "4"))
    LIMITE_ANUAL_MULTIPLICADOR: float = float(os.getenv("LIMITE_ANUAL_MULTIPLICADOR", "1.2"))
    UMBRAL_RIESGO: float = float(os.getenv("UMBRAL_RIESGO", "1.1"))
    SMTP_HOST: str = os.getenv("SMTP_HOST", "").strip()
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USERNAME: str = os.getenv("SMTP_USERNAME", "").strip()
    SMTP_PASSWORD: str = _env_or_file("SMTP_PASSWORD", "").strip()
    SMTP_FROM_EMAIL: str = os.getenv("SMTP_FROM_EMAIL", "").strip()
    SMTP_USE_TLS: bool = os.getenv("SMTP_USE_TLS", "true").strip().lower() in {"1", "true", "yes", "on"}
    SMTP_USE_SSL: bool = os.getenv("SMTP_USE_SSL", "false").strip().lower() in {"1", "true", "yes", "on"}
    TRUST_PROXY_HEADERS: bool = os.getenv("TRUST_PROXY_HEADERS", "false").strip().lower() in {"1", "true", "yes", "on"}
    TRUSTED_PROXY_IPS: list[str] = [
        ip.strip()
        for ip in os.getenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1").split(",")
        if ip.strip()
    ]
    RATE_LIMIT_REDIS_URL: str = os.getenv("RATE_LIMIT_REDIS_URL", "").strip()
    RATE_LIMIT_REDIS_PREFIX: str = os.getenv("RATE_LIMIT_REDIS_PREFIX", "auth:rate").strip() or "auth:rate"
    ENABLE_RESET_OPERATIVO: bool = os.getenv(
        "ENABLE_RESET_OPERATIVO",
        "true" if APP_ENV in {"development", "test", "local", "internal"} else "false",
    ).strip().lower() in {"1", "true", "yes", "on"}
    ENABLE_TURNOS_EXCEL_ENDPOINTS: bool = os.getenv(
        "ENABLE_TURNOS_EXCEL_ENDPOINTS",
        "false",
    ).strip().lower() in {"1", "true", "yes", "on"}
    ENABLE_SIGADE_EXCEL_ENDPOINTS: bool = os.getenv(
        "ENABLE_SIGADE_EXCEL_ENDPOINTS",
        "false",
    ).strip().lower() in {"1", "true", "yes", "on"}
    IMPORT_MAX_BYTES: int = int(os.getenv("IMPORT_MAX_BYTES", str(5 * 1024 * 1024)))
    BOOTSTRAP_ADMIN_ENABLED: bool = os.getenv("BOOTSTRAP_ADMIN_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}
    BOOTSTRAP_ADMIN_USERNAME: str = os.getenv("BOOTSTRAP_ADMIN_USERNAME", "").strip()
    BOOTSTRAP_ADMIN_PASSWORD: str = _env_or_file("BOOTSTRAP_ADMIN_PASSWORD", "").strip()
    BOOTSTRAP_ADMIN_NOMBRE_COMPLETO: str = os.getenv("BOOTSTRAP_ADMIN_NOMBRE_COMPLETO", "").strip()
    FRANJAS_SEED_ON_STARTUP: bool = os.getenv("FRANJAS_SEED_ON_STARTUP", "false").strip().lower() in {"1", "true", "yes", "on"}

    def __init__(self):
        if not self.DB_URL:
            raise ValueError("DATABASE_URL es obligatorio y no puede estar vacío")
        if not self.JWT_SECRET:
            raise ValueError("JWT_SECRET es obligatorio y no puede estar vacío")
        if len(self.JWT_SECRET) < 32:
            raise ValueError("JWT_SECRET debe tener al menos 32 caracteres")
        if "*" in self.CORS_ALLOW_ORIGINS:
            raise ValueError("CORS_ALLOW_ORIGINS no puede usar '*' con credenciales habilitadas")
        if self.SESSION_COOKIE_SAMESITE.lower() not in {"lax", "strict", "none"}:
            raise ValueError("SESSION_COOKIE_SAMESITE debe ser lax, strict o none")
        if self.TRUST_PROXY_HEADERS and not self.TRUSTED_PROXY_IPS:
            raise ValueError("TRUST_PROXY_HEADERS=true requiere TRUSTED_PROXY_IPS configurado")
        if self.APP_ENV == "production":
            if any("localhost" in origin or "127.0.0.1" in origin for origin in self.CORS_ALLOW_ORIGINS):
                raise ValueError("En producción CORS_ALLOW_ORIGINS debe usar dominios reales, no localhost")
        if self.APP_ENV in {"production", "staging"} and self.ENABLE_RESET_OPERATIVO:
            raise ValueError("ENABLE_RESET_OPERATIVO debe ser false en entornos no locales")


settings = Settings()
