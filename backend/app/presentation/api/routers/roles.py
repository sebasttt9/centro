from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.infrastructure.security.audit import register_audit_event
from app.domain.models.rol import Rol
from app.domain.models.usuario import Usuario
from app.domain.schemas.rol import RolCreate, RolRead
from typing import List

router = APIRouter(prefix="/roles", tags=["roles"], dependencies=[Depends(require_admin_user)])

@router.get("/", response_model=List[RolRead])
def listar_roles(db: Session = Depends(get_db)):
    roles = db.query(Rol).all()
    return roles

@router.post("/", response_model=RolRead)
def crear_rol(
    rol: RolCreate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    nuevo_rol = Rol(**rol.model_dump())
    db.add(nuevo_rol)
    db.commit()
    db.refresh(nuevo_rol)
    register_audit_event(db, current_user, "ROL_CREADO", f"Rol creado: id={nuevo_rol.id}, nombre={nuevo_rol.nombre}")
    return nuevo_rol

@router.get("/{rol_id}", response_model=RolRead)
def obtener_rol(rol_id: int, db: Session = Depends(get_db)):
    rol = db.query(Rol).filter(Rol.id == rol_id).first()
    if not rol:
        raise HTTPException(status_code=404, detail="Rol no encontrado")
    return rol

@router.put("/{rol_id}", response_model=RolRead)
def actualizar_rol(
    rol_id: int,
    rol: RolCreate,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    rol_existente = db.query(Rol).filter(Rol.id == rol_id).first()
    if not rol_existente:
        raise HTTPException(status_code=404, detail="Rol no encontrado")
    for key, value in rol.model_dump().items():
        setattr(rol_existente, key, value)
    db.commit()
    db.refresh(rol_existente)
    register_audit_event(
        db,
        current_user,
        "ROL_ACTUALIZADO",
        f"Rol actualizado: id={rol_existente.id}, nombre={rol_existente.nombre}",
    )
    return rol_existente

@router.delete("/{rol_id}")
def eliminar_rol(
    rol_id: int,
    db: Session = Depends(get_db),
    current_user: Usuario = Depends(require_admin_user),
):
    rol = db.query(Rol).filter(Rol.id == rol_id).first()
    if not rol:
        raise HTTPException(status_code=404, detail="Rol no encontrado")
    role_name = rol.nombre
    db.delete(rol)
    db.commit()
    register_audit_event(db, current_user, "ROL_ELIMINADO", f"Rol eliminado: id={rol_id}, nombre={role_name}")
    return {"ok": True}
