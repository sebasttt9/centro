from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.domain.models.motivo import Motivo
from app.domain.schemas.motivo import MotivoCreate, MotivoRead
from typing import List

router = APIRouter(prefix="/motivos", tags=["motivos"], dependencies=[Depends(require_admin_user)])

@router.get("/", response_model=List[MotivoRead])
def listar_motivos(db: Session = Depends(get_db)):
    motivos = db.query(Motivo).all()
    return motivos

@router.post("/", response_model=MotivoRead)
def crear_motivo(motivo: MotivoCreate, db: Session = Depends(get_db)):
    nuevo_motivo = Motivo(**motivo.model_dump())
    db.add(nuevo_motivo)
    db.commit()
    db.refresh(nuevo_motivo)
    return nuevo_motivo

@router.get("/{motivo_id}", response_model=MotivoRead)
def obtener_motivo(motivo_id: int, db: Session = Depends(get_db)):
    motivo = db.query(Motivo).filter(Motivo.id == motivo_id).first()
    if not motivo:
        raise HTTPException(status_code=404, detail="Motivo no encontrado")
    return motivo

@router.put("/{motivo_id}", response_model=MotivoRead)
def actualizar_motivo(motivo_id: int, motivo: MotivoCreate, db: Session = Depends(get_db)):
    motivo_existente = db.query(Motivo).filter(Motivo.id == motivo_id).first()
    if not motivo_existente:
        raise HTTPException(status_code=404, detail="Motivo no encontrado")
    for key, value in motivo.model_dump().items():
        setattr(motivo_existente, key, value)
    db.commit()
    db.refresh(motivo_existente)
    return motivo_existente

@router.delete("/{motivo_id}")
def eliminar_motivo(motivo_id: int, db: Session = Depends(get_db)):
    motivo = db.query(Motivo).filter(Motivo.id == motivo_id).first()
    if not motivo:
        raise HTTPException(status_code=404, detail="Motivo no encontrado")
    db.delete(motivo)
    db.commit()
    return {"ok": True}
