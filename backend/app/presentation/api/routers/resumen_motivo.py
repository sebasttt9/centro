
from fastapi import APIRouter, HTTPException, Depends
from app.domain.schemas.resumen_motivo import ResumenMotivoCreate, ResumenMotivoRead
from app.domain.models.resumen_motivo import ResumenMotivo
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user
from sqlalchemy.orm import Session
from typing import List

router = APIRouter(prefix="/resumen-motivo", tags=["resumen-motivo"], dependencies=[Depends(get_current_user)])

@router.get("/", response_model=List[ResumenMotivoRead])
def listar_resumen_motivo(db: Session = Depends(get_db)):
    return db.query(ResumenMotivo).order_by(ResumenMotivo.id.desc()).all()

@router.post("/", response_model=ResumenMotivoRead)
def crear_resumen_motivo(resumen: ResumenMotivoCreate, db: Session = Depends(get_db)):
    nuevo = ResumenMotivo(**resumen.model_dump())
    db.add(nuevo)
    db.commit()
    db.refresh(nuevo)
    return nuevo

@router.get("/{resumen_id}", response_model=ResumenMotivoRead)
def obtener_resumen_motivo(resumen_id: int, db: Session = Depends(get_db)):
    resumen = db.query(ResumenMotivo).filter(ResumenMotivo.id == resumen_id).first()
    if not resumen:
        raise HTTPException(status_code=404, detail="Resumen motivo no encontrado")
    return resumen

@router.put("/{resumen_id}", response_model=ResumenMotivoRead)
def actualizar_resumen_motivo(resumen_id: int, resumen: ResumenMotivoCreate, db: Session = Depends(get_db)):
    existente = db.query(ResumenMotivo).filter(ResumenMotivo.id == resumen_id).first()
    if not existente:
        raise HTTPException(status_code=404, detail="Resumen motivo no encontrado")
    for key, value in resumen.model_dump().items():
        setattr(existente, key, value)
    db.commit()
    db.refresh(existente)
    return existente

@router.delete("/{resumen_id}")
def eliminar_resumen_motivo(resumen_id: int, db: Session = Depends(get_db)):
    resumen = db.query(ResumenMotivo).filter(ResumenMotivo.id == resumen_id).first()
    if not resumen:
        raise HTTPException(status_code=404, detail="Resumen motivo no encontrado")
    db.delete(resumen)
    db.commit()
    return {"ok": True}
