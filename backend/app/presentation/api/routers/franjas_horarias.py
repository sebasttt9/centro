from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.domain.models.franja_horaria import FranjaHoraria
from app.domain.schemas.franja_horaria import (
    FranjaHorariaCreate,
    FranjaHorariaRead,
    FranjaHorariaUpdate,
)

router = APIRouter(
    prefix="/franjas-horarias",
    tags=["franjas-horarias"],
    dependencies=[Depends(require_admin_user)],
)


@router.get("/", response_model=List[FranjaHorariaRead])
def listar_franjas(solo_activas: bool = False, db: Session = Depends(get_db)):
    query = db.query(FranjaHoraria)
    if solo_activas:
        query = query.filter(FranjaHoraria.activo == True)  # noqa: E712
    franjas = query.order_by(FranjaHoraria.orden, FranjaHoraria.id).all()
    return [FranjaHorariaRead.model_validate(f) for f in franjas]


@router.post("/", response_model=FranjaHorariaRead, status_code=201)
def crear_franja(payload: FranjaHorariaCreate, db: Session = Depends(get_db)):
    nueva = FranjaHoraria(**payload.model_dump())
    db.add(nueva)
    db.commit()
    db.refresh(nueva)
    return FranjaHorariaRead.model_validate(nueva)


@router.put("/{franja_id}", response_model=FranjaHorariaRead)
def actualizar_franja(
    franja_id: int,
    payload: FranjaHorariaUpdate,
    db: Session = Depends(get_db),
):
    franja = db.query(FranjaHoraria).filter(FranjaHoraria.id == franja_id).first()
    if not franja:
        raise HTTPException(status_code=404, detail="Franja no encontrada")
    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(franja, field, value)
    db.commit()
    db.refresh(franja)
    return FranjaHorariaRead.model_validate(franja)


@router.delete("/{franja_id}", status_code=204)
def eliminar_franja(franja_id: int, db: Session = Depends(get_db)):
    franja = db.query(FranjaHoraria).filter(FranjaHoraria.id == franja_id).first()
    if not franja:
        raise HTTPException(status_code=404, detail="Franja no encontrada")
    db.delete(franja)
    db.commit()
