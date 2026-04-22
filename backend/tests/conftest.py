import os
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test.db"
os.environ["JWT_SECRET"] = "test_jwt_secret_key_with_minimum_32_chars"
os.environ["APP_ENV"] = "test"
os.environ["CORS_ALLOW_ORIGINS"] = "http://localhost:4200"
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"
os.environ["RATE_LIMIT_DISABLED"] = "true"
os.environ["SESSION_COOKIE_SECURE"] = "false"
os.environ["CSRF_COOKIE_SECURE"] = "false"
os.environ["HSTS_ENABLED"] = "false"
os.environ["ENABLE_RESET_OPERATIVO"] = "false"
os.environ["ENABLE_TURNOS_EXCEL_ENDPOINTS"] = "true"
os.environ["ENABLE_SIGADE_EXCEL_ENDPOINTS"] = "true"

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.infrastructure.db.database import Base, SessionLocal, engine
from app.infrastructure.db.database import  get_db
import app.infrastructure.db.models as db_models  # noqa: F401
from app.domain.models.rol import Rol
from app.domain.models.usuario import Usuario
from app.infrastructure.security.jwt import get_password_hash
from app.infrastructure.security.rate_limiter import reset_rate_limit_state


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    db_file = Path("test.db")
    if db_file.exists():
        engine.dispose()
        db_file.unlink()
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if db_file.exists():
        db_file.unlink()


@pytest.fixture()
def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(autouse=True)
def reset_rate_limiter_each_test():
    reset_rate_limit_state()
    yield
    reset_rate_limit_state()


@pytest.fixture()
def client(db_session):
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture()
def auth_headers(client, db_session):
    rol = db_session.query(Rol).filter(Rol.nombre == "ADMIN").first()
    if rol is None:
        rol = Rol(nombre="ADMIN")
        db_session.add(rol)
        db_session.commit()
        db_session.refresh(rol)

    usuario = db_session.query(Usuario).filter(Usuario.username == "admin").first()
    if usuario is None:
        usuario = Usuario(
            username="admin",
            password_hash=get_password_hash("admin123"),
            nombre_completo="Admin Principal",
            rol_id=rol.id,
            activo=True,
        )
        db_session.add(usuario)
        db_session.commit()

    res = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
