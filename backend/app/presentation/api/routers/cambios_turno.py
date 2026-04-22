from datetime import date, datetime
import re
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from app.domain.schemas.cambio_turno import CambioTurnoCreate, CambioTurnoRead
from app.domain.models.cambio_turno import CambioTurno
from app.domain.models.agente import Agente
from app.domain.models.turno import Turno
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.asignacion_calendario import AsignacionCalendario
from app.domain.models.solicitudes_motivo import SolicitudMotivo
from app.domain.schemas.solicitudes_motivo import SolicitudEstado
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from sqlalchemy.orm import Session
from typing import List
from app.domain.services.calendar_modules import (
    DEFAULT_CALENDAR_MODULE,
    normalize_calendar_module,
    parse_enabled_modules,
)
from app.domain.services.horas_utils import calcular_bloque_horas_por_turno

router = APIRouter(prefix="/cambios-turno", tags=["cambios-turno"], dependencies=[Depends(require_admin_user)])

SOBRETIEMPO_AUTOMATICO_POR_TURNO = {
    "T": {"horas_100": 0.0, "horas_50": 7.5, "horas_25": 0.0},
    "N": {"horas_100": 0.0, "horas_50": 0.0, "horas_25": 3.5},
}


def _get_sobretiempo_config_por_codigo(codigo: str | None) -> dict | None:
    codigo_normalizado = (codigo or "").strip().upper()
    if not codigo_normalizado:
        return None
    if "N" in codigo_normalizado:
        return SOBRETIEMPO_AUTOMATICO_POR_TURNO.get("N")
    if "T" in codigo_normalizado:
        return SOBRETIEMPO_AUTOMATICO_POR_TURNO.get("T")
    return None


class CambioTurnoDirectoPayload(BaseModel):
    solicitante_id: int
    receptor_id: int
    anio: int
    mes: int
    dia: int
    modulo_calendario: str
    motivo_id: int | None = None
    tipo_cambio: str = "operador"


def _assert_agente_habilitado_en_modulo(db: Session, agente_id: int, modulo_calendario: str):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    modulos_habilitados = parse_enabled_modules(getattr(agente, "calendarios_habilitados", None))
    if modulo_calendario not in modulos_habilitados:
        raise HTTPException(
            status_code=403,
            detail=(
                f"El agente {agente_id} no está habilitado en el módulo {modulo_calendario}"
            ),
        )
    return agente


def _turno_class(turno: Turno) -> str | None:
    source = f"{(turno.codigo or '').lower()} {(turno.nombre or '').lower()}"
    if re.search(r"4[\s_-]?2", source):
        return "4-2"
    if re.search(r"5[\s_-]?2", source):
        return "5-2"
    return None


def _get_regla_activa(db: Session, agente_id: int, modulo_calendario: str, fecha: date):
    return (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == agente_id,
            AsignacionCalendario.modulo_calendario == modulo_calendario,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.fecha_inicio <= fecha,
            AsignacionCalendario.fecha_fin >= fecha,
        )
        .order_by(AsignacionCalendario.fecha_inicio.desc())
        .first()
    )


def _es_dia_laboral_por_clase(fecha: date, clase_turno: str, fecha_ancla: date) -> bool:
    if clase_turno == "5-2":
        return 0 <= fecha.weekday() <= 4

    if clase_turno != "4-2":
        return True

    diff_days = (fecha - fecha_ancla).days
    if diff_days < 0:
        return False
    return (diff_days % 6) < 4


def _get_fecha_ancla_4_2(db: Session, regla: AsignacionCalendario) -> date:
    if regla.clase_turno != "4-2":
        return regla.fecha_inicio

    reglas_agente = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == regla.agente_id,
            AsignacionCalendario.modulo_calendario == regla.modulo_calendario,
            AsignacionCalendario.clase_turno == "4-2",
        )
        .order_by(AsignacionCalendario.fecha_inicio.asc())
        .all()
    )

    actual = regla
    hubo_cambio = True
    while hubo_cambio:
        hubo_cambio = False
        inicio_actual = actual.fecha_inicio
        for candidata in reglas_agente:
            if candidata.id == actual.id:
                continue
            dia_siguiente = candidata.fecha_fin + date.resolution
            if candidata.fecha_inicio < actual.fecha_inicio and dia_siguiente >= inicio_actual:
                actual = candidata
                hubo_cambio = True
                break

    return actual.fecha_inicio


def _validar_turno_laboral(
    db: Session,
    agente_id: int,
    modulo_calendario: str,
    fecha: date,
    turno: Turno,
):
    if modulo_calendario == "vacaciones":
        return

    regla = _get_regla_activa(db, agente_id, modulo_calendario, fecha)
    if not regla:
        return

    clase = _turno_class(turno)
    if clase and clase != regla.clase_turno:
        raise HTTPException(
            status_code=400,
            detail=(
                f"El turno {turno.codigo} no cumple la clase {regla.clase_turno} "
                "para el calendario seleccionado"
            ),
        )

    fecha_ancla = _get_fecha_ancla_4_2(db, regla)
    if not _es_dia_laboral_por_clase(fecha, regla.clase_turno, fecha_ancla):
        raise HTTPException(
            status_code=400,
            detail="El operador no tiene día laboral válido para intercambio en esa fecha",
        )


def _upsert_modulo_sobretiempos_desde_swap(
    db: Session,
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    turno_id: int,
    motivo_id: int | None,
):
    existing = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.agente_id == agente_id,
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.dia == dia,
            HorasMensuales.modulo_calendario == DEFAULT_CALENDAR_MODULE,
        )
        .first()
    )
    turno = db.query(Turno).filter(Turno.id == turno_id).first()
    bloque = calcular_bloque_horas_por_turno(turno)

    payload = dict(
        agente_id=agente_id,
        anio=anio,
        mes=mes,
        dia=dia,
        turno_id=turno_id,
        motivo_id=motivo_id,
        modulo_calendario=DEFAULT_CALENDAR_MODULE,
        es_cambio_turno=False,
        **bloque,
    )

    if existing:
        for key, value in payload.items():
            setattr(existing, key, value)
    else:
        db.add(HorasMensuales(**payload))


def _sincronizar_sobretiempo_automatico_desde_turno(
    db: Session,
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    modulo_calendario: str,
    turno: Turno | None,
    motivo_id: int | None = None,
) -> None:
    if modulo_calendario in ("sobretiempos", "subsistencias"):
        return

    registro_sobretiempo = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == agente_id,
        HorasMensuales.anio == anio,
        HorasMensuales.mes == mes,
        HorasMensuales.dia == dia,
        HorasMensuales.modulo_calendario == "sobretiempos",
    ).first()

    config = _get_sobretiempo_config_por_codigo(turno.codigo if turno else None)
    if not config:
        if registro_sobretiempo:
            db.delete(registro_sobretiempo)
        return

    payload = {
        "agente_id": agente_id,
        "anio": anio,
        "mes": mes,
        "dia": dia,
        "turno_id": None,
        "motivo_id": motivo_id,
        "modulo_calendario": "sobretiempos",
        "horas_extras": float(config["horas_100"]),
        "horas_suplementarias": float(config["horas_50"]),
        "horas_100": float(config["horas_100"]),
        "horas_50": float(config["horas_50"]),
        "horas_nocturnas": float(config["horas_25"]),
        "horas_25": float(config["horas_25"]),
        "hora_inicio": turno.hora_inicio,
        "hora_fin": turno.hora_fin,
    }

    if registro_sobretiempo:
        for key, value in payload.items():
            setattr(registro_sobretiempo, key, value)
        return

    db.add(HorasMensuales(**payload))

@router.get("/", response_model=List[CambioTurnoRead])
def listar_cambios(db: Session = Depends(get_db)):
    return db.query(CambioTurno).order_by(CambioTurno.id.desc()).all()

@router.post("/", response_model=CambioTurnoRead)
def crear_cambio(cambio: CambioTurnoCreate, db: Session = Depends(get_db)):
    nuevo = CambioTurno(**cambio.model_dump())
    db.add(nuevo)
    db.commit()
    db.refresh(nuevo)
    return nuevo


@router.post("/directo")
def crear_cambio_directo(payload: CambioTurnoDirectoPayload, db: Session = Depends(get_db)):
    if payload.solicitante_id == payload.receptor_id:
        raise HTTPException(status_code=400, detail="Debe seleccionar dos operadores diferentes")

    try:
        modulo_calendario = normalize_calendar_module(payload.modulo_calendario)
    except ValueError:
        raise HTTPException(status_code=400, detail="Módulo de calendario inválido")

    _assert_agente_habilitado_en_modulo(db, payload.solicitante_id, modulo_calendario)
    _assert_agente_habilitado_en_modulo(db, payload.receptor_id, modulo_calendario)

    fecha = date(payload.anio, payload.mes, payload.dia)

    reg_solicitante = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.agente_id == payload.solicitante_id,
            HorasMensuales.anio == payload.anio,
            HorasMensuales.mes == payload.mes,
            HorasMensuales.dia == payload.dia,
            HorasMensuales.modulo_calendario == modulo_calendario,
            HorasMensuales.turno_id.isnot(None),
        )
        .first()
    )
    reg_receptor = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.agente_id == payload.receptor_id,
            HorasMensuales.anio == payload.anio,
            HorasMensuales.mes == payload.mes,
            HorasMensuales.dia == payload.dia,
            HorasMensuales.modulo_calendario == modulo_calendario,
            HorasMensuales.turno_id.isnot(None),
        )
        .first()
    )

    if not reg_solicitante or not reg_receptor:
        raise HTTPException(
            status_code=400,
            detail="Ambos operadores deben tener un turno válido en ese día para realizar el intercambio",
        )

    turno_solicitante = db.query(Turno).filter(Turno.id == reg_solicitante.turno_id).first()
    turno_receptor = db.query(Turno).filter(Turno.id == reg_receptor.turno_id).first()

    if not turno_solicitante or not turno_receptor:
        raise HTTPException(status_code=400, detail="No se pudo resolver turnos para el intercambio")

    if turno_solicitante.modulo_calendario != modulo_calendario or turno_receptor.modulo_calendario != modulo_calendario:
        raise HTTPException(
            status_code=400,
            detail="Los turnos a intercambiar deben pertenecer al mismo calendario activo",
        )

    _validar_turno_laboral(db, payload.solicitante_id, modulo_calendario, fecha, turno_solicitante)
    _validar_turno_laboral(db, payload.receptor_id, modulo_calendario, fecha, turno_receptor)

    nuevo_turno_solicitante = turno_receptor
    nuevo_turno_receptor = turno_solicitante

    bloque_solicitante = calcular_bloque_horas_por_turno(nuevo_turno_solicitante)
    bloque_receptor = calcular_bloque_horas_por_turno(nuevo_turno_receptor)

    reg_solicitante.turno_id = nuevo_turno_solicitante.id
    reg_solicitante.motivo_id = payload.motivo_id
    reg_solicitante.es_cambio_turno = True
    for key, value in bloque_solicitante.items():
        setattr(reg_solicitante, key, value)

    reg_receptor.turno_id = nuevo_turno_receptor.id
    reg_receptor.motivo_id = payload.motivo_id
    reg_receptor.es_cambio_turno = True
    for key, value in bloque_receptor.items():
        setattr(reg_receptor, key, value)

    if modulo_calendario != DEFAULT_CALENDAR_MODULE and modulo_calendario != "supervisores":
        _upsert_modulo_sobretiempos_desde_swap(
            db,
            payload.solicitante_id,
            payload.anio,
            payload.mes,
            payload.dia,
            nuevo_turno_solicitante.id,
            payload.motivo_id,
        )
        _upsert_modulo_sobretiempos_desde_swap(
            db,
            payload.receptor_id,
            payload.anio,
            payload.mes,
            payload.dia,
            nuevo_turno_receptor.id,
            payload.motivo_id,
        )

    _sincronizar_sobretiempo_automatico_desde_turno(
        db,
        payload.solicitante_id,
        payload.anio,
        payload.mes,
        payload.dia,
        modulo_calendario,
        nuevo_turno_solicitante,
        payload.motivo_id,
    )
    _sincronizar_sobretiempo_automatico_desde_turno(
        db,
        payload.receptor_id,
        payload.anio,
        payload.mes,
        payload.dia,
        modulo_calendario,
        nuevo_turno_receptor,
        payload.motivo_id,
    )

    nuevo = CambioTurno(
        solicitante_id=payload.solicitante_id,
        receptor_id=payload.receptor_id,
        fecha=datetime(payload.anio, payload.mes, payload.dia),
        motivo_id=payload.motivo_id,
    )
    db.add(nuevo)

    if (payload.tipo_cambio or "operador").strip().lower() == "empresa":
        solicitud_empresa = SolicitudMotivo(
            estado=SolicitudEstado.APROBADA,
            anio=payload.anio,
            mes=payload.mes,
            dia=payload.dia,
            motivo="Cambio por empresa",
            descripcion="Intercambio aplicado por empresa",
            tipo="cambio_turno",
            motivo_id=payload.motivo_id,
            agente_id=payload.solicitante_id,
            agente_cambio_id=payload.receptor_id,
            fecha_inicial=f"{payload.anio:04d}-{payload.mes:02d}-{payload.dia:02d}",
            fecha_final=f"{payload.anio:04d}-{payload.mes:02d}-{payload.dia:02d}",
            turno_id=None,
            comentario="empresa_directo",
            modulo_calendario=modulo_calendario,
        )
        db.add(solicitud_empresa)

    db.commit()
    db.refresh(nuevo)

    return {
        "ok": True,
        "detail": "Intercambio de turno aplicado correctamente",
        "cambio_id": nuevo.id,
        "solicitante_turno_id": reg_solicitante.turno_id,
        "receptor_turno_id": reg_receptor.turno_id,
    }
