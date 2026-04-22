from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.domain.models.agente import Agente
from app.domain.models.asignacion_calendario import AsignacionCalendario
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.resumen_motivo import ResumenMotivo
from app.domain.models.acumulado_anual import AcumuladoAnual
from app.domain.models.meta_acumulado_anual import MetaAcumuladoAnual
from app.domain.models.cambio_turno import CambioTurno
from app.domain.models.solicitudes_motivo import SolicitudMotivo
from app.domain.schemas.agente import AgenteCreate, AgenteRead
from app.domain.services.calendar_modules import parse_enabled_modules, serialize_enabled_modules
from typing import List
import logging
from pydantic import parse_obj_as
import traceback

router = APIRouter(prefix="/agentes", tags=["agentes"], dependencies=[Depends(require_admin_user)])

@router.get("/", response_model=List[AgenteRead])
def listar_agentes(db: Session = Depends(get_db)):
    try:
        agentes = db.query(Agente).all()
        agentes_dict = []
        for agente in agentes:
            item = {key: value for key, value in agente.__dict__.items() if key != "_sa_instance_state"}
            item["calendarios_habilitados"] = parse_enabled_modules(item.get("calendarios_habilitados"))
            agentes_dict.append(item)
        return parse_obj_as(List[AgenteRead], agentes_dict)
    except Exception as e:
        logging.error("Error al procesar la solicitud:")
        logging.error(traceback.format_exc())
        raise

@router.post("/", response_model=AgenteRead)
def crear_agente(agente: AgenteCreate, db: Session = Depends(get_db)):
    payload = agente.model_dump()
    payload["calendarios_habilitados"] = serialize_enabled_modules(payload.get("calendarios_habilitados"))
    nuevo_agente = Agente(**payload)
    db.add(nuevo_agente)
    db.commit()
    db.refresh(nuevo_agente)
    response = {key: value for key, value in nuevo_agente.__dict__.items() if key != "_sa_instance_state"}
    response["calendarios_habilitados"] = parse_enabled_modules(response.get("calendarios_habilitados"))
    return response

@router.get("/{agente_id}", response_model=AgenteRead)
def obtener_agente(agente_id: int, db: Session = Depends(get_db)):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    payload = {key: value for key, value in agente.__dict__.items() if key != "_sa_instance_state"}
    payload["calendarios_habilitados"] = parse_enabled_modules(payload.get("calendarios_habilitados"))
    return payload

@router.put("/{agente_id}", response_model=AgenteRead)
def actualizar_agente(agente_id: int, agente: AgenteCreate, db: Session = Depends(get_db)):
    agente_existente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente_existente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    payload = agente.model_dump()
    payload["calendarios_habilitados"] = serialize_enabled_modules(payload.get("calendarios_habilitados"))
    for key, value in payload.items():
        setattr(agente_existente, key, value)
    db.commit()
    db.refresh(agente_existente)
    response = {key: value for key, value in agente_existente.__dict__.items() if key != "_sa_instance_state"}
    response["calendarios_habilitados"] = parse_enabled_modules(response.get("calendarios_habilitados"))
    return response

@router.delete("/{agente_id}")
def eliminar_agente(agente_id: int, db: Session = Depends(get_db)):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")

    try:
        db.query(CambioTurno).filter(
            (CambioTurno.solicitante_id == agente_id) | (CambioTurno.receptor_id == agente_id)
        ).delete(synchronize_session=False)
        db.query(SolicitudMotivo).filter(
            (SolicitudMotivo.agente_id == agente_id) | (SolicitudMotivo.agente_cambio_id == agente_id)
        ).delete(synchronize_session=False)
        db.query(AsignacionCalendario).filter(AsignacionCalendario.agente_id == agente_id).delete(synchronize_session=False)
        db.query(HorasMensuales).filter(HorasMensuales.agente_id == agente_id).delete(synchronize_session=False)
        db.query(ResumenMotivo).filter(ResumenMotivo.agente_id == agente_id).delete(synchronize_session=False)
        db.query(AcumuladoAnual).filter(AcumuladoAnual.agente_id == agente_id).delete(synchronize_session=False)
        db.query(MetaAcumuladoAnual).filter(MetaAcumuladoAnual.agente_id == agente_id).delete(synchronize_session=False)

        db.delete(agente)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="No se pudo eliminar el operador porque mantiene referencias relacionadas."
        )

    return {"ok": True}
