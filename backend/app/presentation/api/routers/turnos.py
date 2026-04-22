from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.domain.models.turno import Turno
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.schemas.turno import TurnoCreate, TurnoRead
from app.domain.services.calendar_modules import normalize_calendar_module
from typing import List
import logging
from datetime import time
from datetime import datetime, timedelta
from sqlalchemy.exc import DataError
from sqlalchemy import func

router = APIRouter(prefix="/turnos", tags=["turnos"], dependencies=[Depends(require_admin_user)])
logger = logging.getLogger("uvicorn")

@router.get("/", response_model=List[TurnoRead])
def listar_turnos(modulo_calendario: str | None = None, db: Session = Depends(get_db)):
    try:
        query = db.query(Turno)
        if modulo_calendario:
            modulo_normalizado = normalize_calendar_module(modulo_calendario)
            query = query.filter(func.lower(func.trim(Turno.modulo_calendario)) == modulo_normalizado)
        turnos = query.all()
        return [TurnoRead.from_orm(turno) for turno in turnos]
    except ValueError:
        raise HTTPException(status_code=400, detail="Módulo de calendario inválido")
    except Exception:
        logger.exception("Error al listar turnos")
        raise HTTPException(status_code=500, detail="Error al listar turnos")

def calcular_horas(hora_inicio: time, hora_fin: time) -> str:
    dt_inicio = datetime.combine(datetime.today(), hora_inicio)
    dt_fin = datetime.combine(datetime.today(), hora_fin)
    if dt_fin < dt_inicio:
        dt_fin += timedelta(days=1) 
    diff = dt_fin - dt_inicio
    total_seconds = int(diff.total_seconds())
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60
    return f"{hours:02}:{minutes:02}:{seconds:02}"


def _normalizar_codigo_turno(codigo: str) -> str:
    value = (codigo or "").strip().upper()
    if not value:
        raise HTTPException(status_code=400, detail="El código del turno es obligatorio")
    if len(value) > 20:
        raise HTTPException(status_code=400, detail="El código del turno no puede exceder 20 caracteres")
    return value


@router.post("/", response_model=TurnoRead)
def crear_turno(turno: TurnoCreate, db: Session = Depends(get_db)):
    data = turno.model_dump()
    data['modulo_calendario'] = normalize_calendar_module(data.get('modulo_calendario'))
    data['codigo'] = _normalizar_codigo_turno(data.get('codigo'))
    data['hora'] = calcular_horas(data['hora_inicio'], data['hora_fin'])
    nuevo_turno = Turno(**data)
    db.add(nuevo_turno)
    try:
        db.commit()
        db.refresh(nuevo_turno)
        return nuevo_turno
    except DataError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Datos inválidos para crear turno")

@router.get("/{turno_id}", response_model=TurnoRead)
def obtener_turno(turno_id: int, db: Session = Depends(get_db)):
    turno = db.query(Turno).filter(Turno.id == turno_id).first()
    if not turno:
        raise HTTPException(status_code=404, detail="Turno no encontrado")
    return turno

@router.put("/{turno_id}", response_model=TurnoRead)

def actualizar_turno(turno_id: int, turno: TurnoCreate, db: Session = Depends(get_db)):
    turno_existente = db.query(Turno).filter(Turno.id == turno_id).first()
    if not turno_existente:
        raise HTTPException(status_code=404, detail="Turno no encontrado")
    payload = turno.model_dump()
    payload['modulo_calendario'] = normalize_calendar_module(payload.get('modulo_calendario'))
    payload['codigo'] = _normalizar_codigo_turno(payload.get('codigo'))
    for key, value in payload.items():
        if key in ["hora_inicio", "hora_fin"] and isinstance(value, str):
            value = time.fromisoformat(value)
        setattr(turno_existente, key, value)
    # Calcular y actualizar el campo 'hora' automáticamente
    turno_existente.hora = calcular_horas(turno_existente.hora_inicio, turno_existente.hora_fin)
    try:
        db.commit()
        db.refresh(turno_existente)
        return turno_existente
    except DataError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Datos inválidos para actualizar turno")

@router.delete("/{turno_id}")
def eliminar_turno(turno_id: int, db: Session = Depends(get_db)):
    turno = db.query(Turno).filter(Turno.id == turno_id).first()
    if not turno:
        raise HTTPException(status_code=404, detail="Turno no encontrado")

    db.query(HorasMensuales).filter(HorasMensuales.turno_id == turno_id).delete(synchronize_session=False)
    db.delete(turno)
    db.commit()
    return {"ok": True}
