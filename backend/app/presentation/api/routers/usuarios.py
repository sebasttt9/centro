from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.infrastructure.security.jwt import get_password_hash
from app.infrastructure.security.audit import register_audit_event
from app.domain.models.usuario import Usuario
from app.domain.schemas.usuario import UsuarioCreate, UsuarioRead, UsuarioUpdate
from typing import List

router = APIRouter(prefix="/usuarios", tags=["usuarios"], dependencies=[Depends(require_admin_user)])


def _to_usuario_read(usuario: Usuario) -> UsuarioRead:
    nombre_completo = (usuario.nombre_completo or "").strip()
    partes = nombre_completo.split()
    nombre = partes[0] if partes else ""
    apellido = " ".join(partes[1:]) if len(partes) > 1 else ""
    return UsuarioRead(
        id=usuario.id,
        username=usuario.username,
        nombre=nombre,
        apellido=apellido,
        rol_id=usuario.rol_id,
        activo=usuario.activo,
    )

@router.get("/", response_model=List[UsuarioRead])
def listar_usuarios(db: Session = Depends(get_db)):
    usuarios = db.query(Usuario).all()
    return [_to_usuario_read(usuario) for usuario in usuarios]

@router.post("/", response_model=UsuarioRead)
def crear_usuario(
    usuario: UsuarioCreate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    username_exists = db.query(Usuario).filter(Usuario.username == usuario.username).first()
    if username_exists:
        raise HTTPException(status_code=400, detail="El username ya existe")

    nombre_completo = f"{usuario.nombre.strip()} {usuario.apellido.strip()}".strip()
    nuevo_usuario = Usuario(
        username=usuario.username,
        password_hash=get_password_hash(usuario.password),
        nombre_completo=nombre_completo,
        rol_id=usuario.rol_id,
        activo=usuario.activo,
    )
    db.add(nuevo_usuario)
    db.commit()
    db.refresh(nuevo_usuario)
    register_audit_event(
        db,
        current_user,
        "USUARIO_CREADO",
        f"Usuario creado: id={nuevo_usuario.id}, username={nuevo_usuario.username}",
    )
    return _to_usuario_read(nuevo_usuario)

@router.get("/{usuario_id}", response_model=UsuarioRead)
def obtener_usuario(usuario_id: int, db: Session = Depends(get_db)):
    usuario = db.query(Usuario).filter(Usuario.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    return _to_usuario_read(usuario)

@router.put("/{usuario_id}", response_model=UsuarioRead)
def actualizar_usuario(
    usuario_id: int,
    usuario: UsuarioUpdate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    usuario_existente = db.query(Usuario).filter(Usuario.id == usuario_id).first()
    if not usuario_existente:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    data = usuario.model_dump(exclude_unset=True)

    nombre_actual, apellido_actual = _to_usuario_read(usuario_existente).nombre, _to_usuario_read(usuario_existente).apellido
    nuevo_nombre = data.get("nombre", nombre_actual)
    nuevo_apellido = data.get("apellido", apellido_actual)
    usuario_existente.nombre_completo = f"{nuevo_nombre.strip()} {nuevo_apellido.strip()}".strip()

    if "rol_id" in data:
        usuario_existente.rol_id = data["rol_id"]
    if "activo" in data:
        usuario_existente.activo = data["activo"]
    if "password" in data and data["password"]:
        usuario_existente.password_hash = get_password_hash(data["password"])

    db.commit()
    db.refresh(usuario_existente)
    register_audit_event(
        db,
        current_user,
        "USUARIO_ACTUALIZADO",
        f"Usuario actualizado: id={usuario_existente.id}, username={usuario_existente.username}",
    )
    return _to_usuario_read(usuario_existente)

@router.delete("/{usuario_id}")
def eliminar_usuario(
    usuario_id: int,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    usuario = db.query(Usuario).filter(Usuario.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    username = usuario.username
    db.delete(usuario)
    db.commit()
    register_audit_event(
        db,
        current_user,
        "USUARIO_ELIMINADO",
        f"Usuario eliminado: id={usuario_id}, username={username}",
    )
    return {"ok": True}
