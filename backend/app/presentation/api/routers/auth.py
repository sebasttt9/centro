
from fastapi import APIRouter, HTTPException, Depends, Response, Request
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError
import secrets
from app.domain.schemas.usuario import UsuarioLogin, UsuarioRead
from app.infrastructure.security.jwt import create_access_token, verify_password, get_current_user
from app.infrastructure.security.audit import register_audit_event
from app.infrastructure.security.rate_limiter import (
    check_rate_limit,
    record_login_result,
)
from app.infrastructure.db.database import get_db
from app.domain.models.usuario import Usuario
from app.settings import settings

router = APIRouter(prefix="/auth", tags=["auth"])


def _get_client_ip(request: Request) -> str:
    """Extract client IP. Only trust X-Forwarded-For when explicitly enabled."""
    socket_ip = request.client.host if request.client else "unknown"
    if settings.TRUST_PROXY_HEADERS and socket_ip in settings.TRUSTED_PROXY_IPS:
        forwarded_for = request.headers.get("X-Forwarded-For")
        if forwarded_for:
            return forwarded_for.split(",")[0].strip()
    return socket_ip


def _set_csrf_cookie(response: Response) -> str:
    token = secrets.token_urlsafe(32)
    response.set_cookie(
        key=settings.CSRF_COOKIE_NAME,
        value=token,
        httponly=False,
        secure=settings.CSRF_COOKIE_SECURE,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        max_age=settings.JWT_EXPIRE_MINUTES * 60,
        path="/",
    )
    return token


@router.post("/login")
def login(usuario: UsuarioLogin, request: Request, response: Response, db: Session = Depends(get_db)):
    client_ip = _get_client_ip(request)

    # Rate-limit + brute-force check before touching the database
    allowed, reason = check_rate_limit(client_ip)
    if not allowed:
        raise HTTPException(status_code=429, detail=reason)

    try:
        db_usuario = db.query(Usuario).filter(Usuario.username == usuario.username, Usuario.activo == True).first()
    except OperationalError:
        raise HTTPException(
            status_code=503,
            detail="Base de datos no inicializada: faltan tablas. Configure DATABASE_URL correcta o ejecute inicialización.",
        )
    if not db_usuario or not verify_password(usuario.password, db_usuario.password_hash):
        record_login_result(client_ip, success=False)
        register_audit_event(
            db,
            None,
            "LOGIN_FALLIDO",
            f"username={usuario.username}, ip={client_ip}",
        )
        raise HTTPException(
            status_code=401,
            detail="Credenciales incorrectas.",
        )

    record_login_result(client_ip, success=True)
    access_token = create_access_token(data={"sub": db_usuario.username})
    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=settings.SESSION_COOKIE_HTTPONLY,
        secure=settings.SESSION_COOKIE_SECURE,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        max_age=settings.JWT_EXPIRE_MINUTES * 60,
        path="/",
    )
    csrf_token = _set_csrf_cookie(response)
    register_audit_event(
        db,
        db_usuario,
        "LOGIN_EXITOSO",
        f"username={db_usuario.username}, ip={client_ip}",
    )
    return {"access_token": access_token, "token_type": "bearer", "csrf_token": csrf_token}


@router.post("/logout")
def logout(
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(get_current_user),
):
    response.delete_cookie(
        key="access_token",
        path="/",
        secure=settings.SESSION_COOKIE_SECURE,
        httponly=settings.SESSION_COOKIE_HTTPONLY,
        samesite=settings.SESSION_COOKIE_SAMESITE,
    )
    response.delete_cookie(
        key=settings.CSRF_COOKIE_NAME,
        path="/",
        secure=settings.CSRF_COOKIE_SECURE,
        httponly=False,
        samesite=settings.SESSION_COOKIE_SAMESITE,
    )
    client_ip = _get_client_ip(request)
    register_audit_event(
        db,
        current_user,
        "LOGOUT",
        f"username={current_user.username}, ip={client_ip}",
    )
    return {"ok": True}

# El endpoint /me requiere autenticación JWT, aquí solo se deja como placeholder
@router.get("/me", response_model=UsuarioRead)
def get_me(
    request: Request,
    response: Response,
    current_user: Usuario = Depends(get_current_user),
):
    if not request.cookies.get(settings.CSRF_COOKIE_NAME):
        _set_csrf_cookie(response)

    nombre_completo = (current_user.nombre_completo or "").strip()
    partes = nombre_completo.split()
    nombre = partes[0] if partes else ""
    apellido = " ".join(partes[1:]) if len(partes) > 1 else ""
    return UsuarioRead(
        id=current_user.id,
        username=current_user.username,
        nombre=nombre,
        apellido=apellido,
        rol_id=current_user.rol_id,
        activo=current_user.activo,
    )
