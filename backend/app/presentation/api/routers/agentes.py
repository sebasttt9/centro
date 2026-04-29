from fastapi import APIRouter, HTTPException, Depends, UploadFile, File
from fastapi.responses import StreamingResponse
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
from io import BytesIO
import pandas as pd
from pydantic import parse_obj_as
import traceback
from openpyxl import Workbook

DEFAULT_EXCEL_FILENAME = "plantilla_operadores.xlsx"

router = APIRouter(prefix="/agentes", tags=["agentes"], dependencies=[Depends(require_admin_user)])


def _agente_to_dict(agente: Agente) -> dict:
    item = {key: value for key, value in agente.__dict__.items() if key != "_sa_instance_state"}
    item["calendarios_habilitados"] = parse_enabled_modules(item.get("calendarios_habilitados"))
    return item


def _parse_bool_excel(value) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    text = str(value).strip().lower()
    return text in {"1", "true", "si", "sí", "s", "y", "yes", "activo", "activa", "on"}


def _parse_calendarios_excel(value) -> list[str]:
    if value is None:
        return ["turnos"]
    if isinstance(value, list):
        parsed = [str(item).strip() for item in value if str(item).strip()]
        return parsed or ["turnos"]
    text = str(value).strip()
    if not text:
        return ["turnos"]
    separators = [",", ";", "|"]
    for sep in separators:
        if sep in text:
            values = [part.strip() for part in text.split(sep) if part.strip()]
            return values or ["turnos"]
    return [text]


@router.get("/excel/plantilla")
def exportar_plantilla_agentes_excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "Operadores"
    ws.append(["nombre", "apellido", "legajo", "activo", "calendarios_habilitados"])
    ws.append(["Juan", "Pérez", "OP001", "SI", "turnos; sobretiempos; subsistencias"])
    ws.append(["María", "Gómez", "OP002", "SI", "turnos"])
    ws.append(["", "", "", "", "Usa punto y coma para separar módulos"])

    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 24
    ws.column_dimensions["C"].width = 16
    ws.column_dimensions["D"].width = 12
    ws.column_dimensions["E"].width = 38

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    headers = {"Content-Disposition": f'attachment; filename="{DEFAULT_EXCEL_FILENAME}"'}
    return StreamingResponse(buffer, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers=headers)


@router.post("/excel/importar")
def importar_agentes_excel(file: UploadFile = File(...), db: Session = Depends(get_db)):
    filename = (file.filename or "").lower()
    if not filename.endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Archivo no soportado")

    raw_content = file.file.read()
    if not raw_content:
        raise HTTPException(status_code=400, detail="El archivo está vacío")

    try:
        df = pd.read_excel(BytesIO(raw_content))
    except Exception:
        raise HTTPException(status_code=400, detail="No se pudo leer el Excel. Verifique formato y contenido")

    required_cols = {"nombre", "apellido", "legajo"}
    if not required_cols.issubset(df.columns):
        raise HTTPException(status_code=400, detail=f"Faltan columnas requeridas: {required_cols - set(df.columns)}")

    if df.empty:
        raise HTTPException(status_code=400, detail="El archivo no contiene filas para importar")

    creados = 0
    actualizados = 0
    errores: list[str] = []

    try:
        for index, row in df.iterrows():
            nombre = str(row.get("nombre", "")).strip()
            apellido = str(row.get("apellido", "")).strip()
            legajo = str(row.get("legajo", "")).strip()
            if not nombre or not apellido or not legajo:
                errores.append(f"Fila {index + 2}: nombre/apellido/legajo son obligatorios")
                continue

            activo = _parse_bool_excel(row.get("activo", True))
            calendarios = _parse_calendarios_excel(row.get("calendarios_habilitados"))

            existente = db.query(Agente).filter(Agente.legajo == legajo).first()
            payload = {
                "nombre": nombre,
                "apellido": apellido,
                "legajo": legajo,
                "activo": activo,
                "calendarios_habilitados": serialize_enabled_modules(calendarios),
            }

            if existente:
                for key, value in payload.items():
                    setattr(existente, key, value)
                actualizados += 1
            else:
                db.add(Agente(**payload))
                creados += 1
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Archivo con estructura inválida o datos inconsistentes")

    db.commit()
    return {
        "detail": "Importación completada",
        "creados": creados,
        "actualizados": actualizados,
        "errores": errores,
    }

@router.get("/", response_model=List[AgenteRead])
def listar_agentes(db: Session = Depends(get_db)):
    try:
        agentes = db.query(Agente).all()
        agentes_dict = [_agente_to_dict(agente) for agente in agentes]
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
    return _agente_to_dict(nuevo_agente)

@router.get("/{agente_id}", response_model=AgenteRead)
def obtener_agente(agente_id: int, db: Session = Depends(get_db)):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    return _agente_to_dict(agente)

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
    return _agente_to_dict(agente_existente)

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
