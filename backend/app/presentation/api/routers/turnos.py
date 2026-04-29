from fastapi import APIRouter, HTTPException, Depends, UploadFile, File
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
from io import BytesIO
import pandas as pd
from openpyxl import Workbook
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/turnos", tags=["turnos"], dependencies=[Depends(require_admin_user)])
logger = logging.getLogger("uvicorn")


DEFAULT_TURNOS_EXCEL = "plantilla_turnos.xlsx"


@router.get("/excel/plantilla")
def exportar_plantilla_turnos_excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "Turnos"
    ws.append(["codigo", "hora", "hora_inicio", "hora_fin", "modulo_calendario", "color", "descripcion"])
    ws.append(["M", "08:00:00", "08:00", "16:00", "turnos", "#00aaff", "Turno mañana"])
    ws.append(["T", "16:00:00", "16:00", "00:00", "turnos", "#ffaa00", "Turno tarde"])

    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 12
    ws.column_dimensions["C"].width = 10
    ws.column_dimensions["D"].width = 10
    ws.column_dimensions["E"].width = 18
    ws.column_dimensions["F"].width = 12
    ws.column_dimensions["G"].width = 48

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    headers = {"Content-Disposition": f'attachment; filename="{DEFAULT_TURNOS_EXCEL}"'}
    return StreamingResponse(buffer, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers=headers)


@router.post("/excel/importar")
def importar_turnos_excel(file: UploadFile = File(...), db: Session = Depends(get_db)):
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

    required_cols = {"codigo", "hora_inicio", "hora_fin"}
    if not required_cols.issubset(df.columns):
        raise HTTPException(status_code=400, detail=f"Faltan columnas requeridas: {required_cols - set(df.columns)}")

    creada = 0
    actualizada = 0
    errores: list[str] = []

    try:
        for index, row in df.iterrows():
            codigo = str(row.get("codigo") or "").strip().upper()
            if not codigo:
                errores.append(f"Fila {index + 2}: codigo es obligatorio")
                continue

            modulo = str(row.get("modulo_calendario") or "turnos").strip() or "turnos"
            hora_inicio = row.get("hora_inicio")
            hora_fin = row.get("hora_fin")
            color = str(row.get("color") or "").strip() or None
            descripcion = str(row.get("descripcion") or "").strip() or None

            codigo_norm = codigo
            hora_field = None
            try:
                # normalize start/end times to time objects
                inicio = None
                fin = None
                if pd.notna(hora_inicio):
                    try:
                        inicio = pd.to_datetime(hora_inicio).time()
                    except Exception:
                        inicio = datetime.strptime(str(hora_inicio), "%H:%M").time()
                if pd.notna(hora_fin):
                    try:
                        fin = pd.to_datetime(hora_fin).time()
                    except Exception:
                        fin = datetime.strptime(str(hora_fin), "%H:%M").time()
                if inicio and fin:
                    hora_field = calcular_horas(inicio, fin)
            except Exception:
                hora_field = None

            existing = db.query(Turno).filter(func.upper(func.trim(Turno.codigo)) == codigo_norm, func.coalesce(func.trim(Turno.modulo_calendario), 'turnos') == modulo).first()
            payload = {
                "codigo": codigo_norm,
                "hora_inicio": hora_inicio,
                "hora_fin": hora_fin,
                "hora": hora_field,
                "modulo_calendario": modulo,
                "color": color,
                "descripcion": descripcion,
            }

            if existing:
                for key, value in payload.items():
                    if value is not None:
                        setattr(existing, key, value)
                actualizada += 1
            else:
                db.add(Turno(**{k: v for k, v in payload.items() if v is not None}))
                creada += 1
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Archivo con estructura inválida o datos inconsistentes")

    db.commit()
    return {"detail": "Importación completada", "creados": creada, "actualizados": actualizada, "errores": errores}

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
