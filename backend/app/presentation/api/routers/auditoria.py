from fastapi import APIRouter, HTTPException, Depends
from app.domain.schemas.auditoria import AuditoriaCreate, AuditoriaRead
from app.domain.models.auditoria import Auditoria
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from sqlalchemy.orm import Session
from typing import List

router = APIRouter(prefix="/auditoria", tags=["auditoria"], dependencies=[Depends(require_admin_user)])

@router.get("/", response_model=List[AuditoriaRead])
def listar_auditoria(db: Session = Depends(get_db)):
    return db.query(Auditoria).order_by(Auditoria.id.desc()).all()

@router.post("/", response_model=AuditoriaRead)
def crear_auditoria(auditoria: AuditoriaCreate, db: Session = Depends(get_db)):
    nueva = Auditoria(**auditoria.model_dump())
    db.add(nueva)
    db.commit()
    db.refresh(nueva)
    return nueva

@router.get("/{auditoria_id}", response_model=AuditoriaRead)
def obtener_auditoria(auditoria_id: int, db: Session = Depends(get_db)):
    auditoria = db.query(Auditoria).filter(Auditoria.id == auditoria_id).first()
    if not auditoria:
        raise HTTPException(status_code=404, detail="Auditoría no encontrada")
    return auditoria

@router.delete("/{auditoria_id}")
def eliminar_auditoria(auditoria_id: int, db: Session = Depends(get_db)):
    auditoria = db.query(Auditoria).filter(Auditoria.id == auditoria_id).first()
    if not auditoria:
        raise HTTPException(status_code=404, detail="Auditoría no encontrada")
    db.delete(auditoria)
    db.commit()
    return {"ok": True}
