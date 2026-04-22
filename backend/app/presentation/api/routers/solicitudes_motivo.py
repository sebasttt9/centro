import os
from fastapi import APIRouter, HTTPException, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy import desc
from typing import List, Optional
import logging
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user, require_admin_user
from app.infrastructure.security.audit import register_audit_event
from app.domain.models.agente import Agente
from app.domain.models.solicitudes_motivo import SolicitudMotivo
from app.domain.services.calendar_modules import (
    DEFAULT_CALENDAR_MODULE,
    parse_enabled_modules,
    normalize_calendar_module,
)
from app.domain.services.horas_utils import parse_horas_turno, calcular_bloque_horas_por_turno
from app.domain.schemas.solicitudes_motivo import SolicitudMotivoRead, SolicitudEstado, SolicitudMotivoCreate

MAX_CAMBIOS_POR_OPERADOR = 7
logger = logging.getLogger("uvicorn.error")

router = APIRouter(prefix="/solicitudes-motivo", tags=["solicitudes-motivo"], dependencies=[Depends(get_current_user)])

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


def _assert_agente_habilitado_en_modulo(db: Session, agente_id: int, modulo_calendario: str):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    modulo = normalize_calendar_module(modulo_calendario)
    habilitados = parse_enabled_modules(getattr(agente, "calendarios_habilitados", None))
    if modulo not in habilitados:
        raise HTTPException(status_code=403, detail=f"Agente no habilitado para el módulo '{modulo}'")
    return


def _sincronizar_sobretiempo_automatico_desde_turno(
    db: Session,
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    modulo_calendario: str,
    turno,
    motivo_id: int | None = None,
) -> None:
    from app.domain.models.horas_mensuales import HorasMensuales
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

@router.get("/", response_model=List[SolicitudMotivoRead])
def listar_solicitudes(
    estado: Optional[SolicitudEstado] = Query(None),
    anio: Optional[int] = Query(None),
    mes: Optional[int] = Query(None),
    modulo_calendario: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(SolicitudMotivo)

    if estado:
        query = query.filter(SolicitudMotivo.estado == estado)
    if anio is not None:
        query = query.filter(SolicitudMotivo.anio == anio)
    if mes is not None:
        query = query.filter(SolicitudMotivo.mes == mes)
    if modulo_calendario:
        query = query.filter(SolicitudMotivo.modulo_calendario == normalize_calendar_module(modulo_calendario))

    solicitudes = query.all()
    return solicitudes


@router.post("/", response_model=SolicitudMotivoRead)
def crear_solicitud(payload: SolicitudMotivoCreate, db: Session = Depends(get_db)):
    try:
        payload_data = payload.model_dump()
        modulo_calendario = normalize_calendar_module(payload_data.get("modulo_calendario"))
        payload_data["modulo_calendario"] = modulo_calendario
        _assert_agente_habilitado_en_modulo(db, payload.agente_id, modulo_calendario)
        if payload.tipo == "cambio_turno":
            _assert_agente_habilitado_en_modulo(db, payload.agente_cambio_id, modulo_calendario)

            cambios_actuales = db.query(SolicitudMotivo).filter(
                SolicitudMotivo.tipo == "cambio_turno",
                SolicitudMotivo.agente_id == payload.agente_id,
                SolicitudMotivo.modulo_calendario == modulo_calendario,
                SolicitudMotivo.estado != "RECHAZADA"
            ).count()

            if cambios_actuales >= MAX_CAMBIOS_POR_OPERADOR:
                raise HTTPException(
                    status_code=400,
                    detail=f"El operador alcanzó el límite de {MAX_CAMBIOS_POR_OPERADOR} cambios de turno"
                )

            if not payload_data.get("motivo"):
                payload_data["motivo"] = "Cambio de turno"

        nueva_solicitud = SolicitudMotivo(**payload_data, estado="PENDIENTE")
        db.add(nueva_solicitud)
        db.commit()
        db.refresh(nueva_solicitud)
        register_audit_event(
            db,
            None,
            "SOLICITUD_CREADA",
            (
                f"id={nueva_solicitud.id}, tipo={nueva_solicitud.tipo}, "
                f"agente_id={nueva_solicitud.agente_id}, modulo={nueva_solicitud.modulo_calendario}"
            ),
        )
        return nueva_solicitud
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        logger.exception("Error al crear solicitud")
        db.rollback()
        raise HTTPException(status_code=500, detail="No se pudo crear la solicitud")


@router.post("/{solicitud_id}/rechazar", response_model=SolicitudMotivoRead)
def rechazar_solicitud(
    solicitud_id: int,
    db: Session = Depends(get_db),
    admin_user=Depends(require_admin_user),
):
    solicitud = db.query(SolicitudMotivo).filter(SolicitudMotivo.id == solicitud_id).first()
    if not solicitud:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if solicitud.estado != "PENDIENTE":
        raise HTTPException(status_code=400, detail="Solo se puede rechazar una solicitud pendiente")
    solicitud.estado = "RECHAZADA"
    db.commit()
    db.refresh(solicitud)
    register_audit_event(
        db,
        admin_user,
        "SOLICITUD_RECHAZADA",
        f"id={solicitud.id}, tipo={solicitud.tipo}, agente_id={solicitud.agente_id}",
    )
    return solicitud


@router.post("/reset-cambios/{agente_id}")
def resetear_cambios_operador(
    agente_id: int,
    anio: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    admin_user=Depends(require_admin_user),
):
    query = db.query(SolicitudMotivo).filter(
        SolicitudMotivo.tipo == "cambio_turno",
        SolicitudMotivo.agente_id == agente_id,
        SolicitudMotivo.estado != "RECHAZADA",
    )
    if anio is not None:
        query = query.filter(SolicitudMotivo.anio == anio)

    registros = query.all()
    actualizados = 0
    for solicitud in registros:
        solicitud.estado = "RECHAZADA"
        actualizados += 1

    db.commit()
    register_audit_event(
        db,
        admin_user,
        "SOLICITUDES_RESETEADAS_OPERADOR",
        f"agente_id={agente_id}, anio={anio}, total={actualizados}",
    )
    return {
        "ok": True,
        "agente_id": agente_id,
        "anio": anio,
        "reseteados": actualizados,
    }


@router.post("/reset-cambios-todos")
def resetear_cambios_todos(
    anio: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    admin_user=Depends(require_admin_user),
):
    query = db.query(SolicitudMotivo).filter(
        SolicitudMotivo.tipo == "cambio_turno",
        SolicitudMotivo.estado != "RECHAZADA",
    )
    if anio is not None:
        query = query.filter(SolicitudMotivo.anio == anio)

    registros = query.all()
    agentes = set()
    actualizados = 0
    for solicitud in registros:
        solicitud.estado = "RECHAZADA"
        agentes.add(solicitud.agente_id)
        actualizados += 1

    db.commit()
    register_audit_event(
        db,
        admin_user,
        "SOLICITUDES_RESETEADAS_TODOS",
        f"anio={anio}, total={actualizados}, operadores={len(agentes)}",
    )
    return {
        "ok": True,
        "anio": anio,
        "reseteados": actualizados,
        "operadores_afectados": len(agentes),
    }


@router.post("/{solicitud_id}/aprobar", response_model=SolicitudMotivoRead)
def aprobar_solicitud(
    solicitud_id: int,
    db: Session = Depends(get_db),
    admin_user=Depends(require_admin_user),
):
    solicitud = db.query(SolicitudMotivo).filter(SolicitudMotivo.id == solicitud_id).first()
    if not solicitud:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if solicitud.estado != "PENDIENTE":
        raise HTTPException(status_code=400, detail="Solo se puede aprobar una solicitud pendiente")

    modulo_calendario = normalize_calendar_module(solicitud.modulo_calendario)
    _assert_agente_habilitado_en_modulo(db, solicitud.agente_id, modulo_calendario)
    if solicitud.agente_cambio_id:
        _assert_agente_habilitado_en_modulo(db, solicitud.agente_cambio_id, modulo_calendario)

    # Lógica para guardar en HorasMensuales (soporta rango de fechas)
    from app.domain.models.horas_mensuales import HorasMensuales
    from datetime import datetime, timedelta

    # Determinar rango de fechas
    if solicitud.fecha_inicial and solicitud.fecha_final:
        fecha_ini = datetime.strptime(solicitud.fecha_inicial, "%Y-%m-%d")
        fecha_fin = datetime.strptime(solicitud.fecha_final, "%Y-%m-%d")
        dias_rango = (fecha_fin - fecha_ini).days + 1
        fechas = [fecha_ini + timedelta(days=i) for i in range(dias_rango)]
    elif solicitud.anio and solicitud.mes and solicitud.dia:
        fechas = [datetime(solicitud.anio, solicitud.mes, solicitud.dia)]
    else:
        fechas = []

    from app.domain.models.turno import Turno

    def _parse_horas_turno(turno: Turno | None) -> float:
        return parse_horas_turno(turno)

    def _bloque_horas_por_turno(turno: Turno | None) -> dict:
        return calcular_bloque_horas_por_turno(turno)

    def upsert_horas(agente_id, fecha, turno_id, motivo_id, forzar_horas_cero: bool = False):
        existing = db.query(HorasMensuales).filter(
            HorasMensuales.agente_id == agente_id,
            HorasMensuales.anio == fecha.year,
            HorasMensuales.mes == fecha.month,
            HorasMensuales.dia == fecha.day,
            HorasMensuales.modulo_calendario == modulo_calendario,
        ).first()
        data = dict(
            agente_id=agente_id,
            anio=fecha.year,
            mes=fecha.month,
            dia=fecha.day,
            turno_id=turno_id,
            motivo_id=motivo_id,
            modulo_calendario=modulo_calendario,
        )
        turno_actual = db.query(Turno).filter(Turno.id == turno_id).first() if turno_id else None
        if forzar_horas_cero:
            data['horas_extras'] = 0
            data['horas_suplementarias'] = 0
            data['horas_100'] = 0
            data['horas_50'] = 0
            data['horas_nocturnas'] = 0
            data['horas_25'] = 0
            data['es_cambio_turno'] = False
        else:
            bloque = _bloque_horas_por_turno(turno_actual)
            data.update(bloque)
        # Si estamos en cambio_turno, marcar el flag
        if getattr(upsert_horas, 'es_cambio_turno', False):
            data['es_cambio_turno'] = True
        if existing:
            for k, v in data.items():
                setattr(existing, k, v)
        else:
            db.add(HorasMensuales(**data))

        if modulo_calendario == DEFAULT_CALENDAR_MODULE:
            _sincronizar_sobretiempo_automatico_desde_turno(
                db,
                agente_id,
                fecha.year,
                fecha.month,
                fecha.day,
                DEFAULT_CALENDAR_MODULE,
                turno_actual,
                motivo_id,
            )

        if modulo_calendario != DEFAULT_CALENDAR_MODULE:
            existing_sobre = db.query(HorasMensuales).filter(
                HorasMensuales.agente_id == agente_id,
                HorasMensuales.anio == fecha.year,
                HorasMensuales.mes == fecha.month,
                HorasMensuales.dia == fecha.day,
                HorasMensuales.modulo_calendario == DEFAULT_CALENDAR_MODULE,
            ).first()
            sobre_data = dict(data)
            sobre_data["modulo_calendario"] = DEFAULT_CALENDAR_MODULE
            sobre_data["es_cambio_turno"] = False

            if existing_sobre:
                for k, v in sobre_data.items():
                    setattr(existing_sobre, k, v)
            else:
                db.add(HorasMensuales(**sobre_data))

            _sincronizar_sobretiempo_automatico_desde_turno(
                db,
                agente_id,
                fecha.year,
                fecha.month,
                fecha.day,
                DEFAULT_CALENDAR_MODULE,
                turno_actual,
                motivo_id,
            )

    def _resolver_turno_intercambio(agente_id: int, fecha, turno_id_actual: Optional[int]) -> Optional[int]:
        if turno_id_actual:
            return turno_id_actual

        previo = (
            db.query(HorasMensuales)
            .filter(
                HorasMensuales.agente_id == agente_id,
                HorasMensuales.anio == fecha.year,
                HorasMensuales.mes == fecha.month,
                HorasMensuales.dia <= fecha.day,
                HorasMensuales.modulo_calendario == modulo_calendario,
                HorasMensuales.turno_id.isnot(None),
            )
            .order_by(desc(HorasMensuales.dia))
            .first()
        )

        if previo and previo.turno_id:
            return int(previo.turno_id)

        return None

    try:
        if solicitud.tipo == "vacaciones":
            turno_id_vacaciones = solicitud.turno_id
            if not turno_id_vacaciones:
                turno_vacaciones = db.query(Turno).filter(
                    (Turno.nombre.ilike("%vacacion%")) | (Turno.codigo.ilike("V"))
                ).first()
                turno_id_vacaciones = turno_vacaciones.id if turno_vacaciones else None
            for fecha in fechas:
                upsert_horas(solicitud.agente_id, fecha, turno_id_vacaciones, solicitud.motivo_id, forzar_horas_cero=True)
            solicitud.estado = "APROBADA"
            db.commit()
            db.refresh(solicitud)
        elif solicitud.tipo == "cambio_turno":
            # Intercambiar turnos reales entre ambos agentes en cada fecha
            upsert_horas.es_cambio_turno = True
            for fecha in fechas:
                reg_agente = db.query(HorasMensuales).filter(
                    HorasMensuales.agente_id == solicitud.agente_id,
                    HorasMensuales.anio == fecha.year,
                    HorasMensuales.mes == fecha.month,
                    HorasMensuales.dia == fecha.day,
                    HorasMensuales.modulo_calendario == modulo_calendario,
                ).first()

                reg_cambio = db.query(HorasMensuales).filter(
                    HorasMensuales.agente_id == solicitud.agente_cambio_id,
                    HorasMensuales.anio == fecha.year,
                    HorasMensuales.mes == fecha.month,
                    HorasMensuales.dia == fecha.day,
                    HorasMensuales.modulo_calendario == modulo_calendario,
                ).first() if solicitud.agente_cambio_id else None

                turno_agente = _resolver_turno_intercambio(
                    solicitud.agente_id,
                    fecha,
                    reg_agente.turno_id if reg_agente else None,
                )
                turno_cambio = _resolver_turno_intercambio(
                    solicitud.agente_cambio_id,
                    fecha,
                    reg_cambio.turno_id if reg_cambio else None,
                ) if solicitud.agente_cambio_id else None

                if not turno_agente or not turno_cambio:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"No se pudo resolver ambos turnos para el intercambio "
                            f"({fecha.year}-{fecha.month:02d}-{fecha.day:02d})."
                        ),
                    )

                upsert_horas(solicitud.agente_id, fecha, turno_cambio, solicitud.motivo_id)
                if solicitud.agente_cambio_id:
                    upsert_horas(solicitud.agente_cambio_id, fecha, turno_agente, solicitud.motivo_id)
            upsert_horas.es_cambio_turno = False
            solicitud.estado = "APROBADA"
            db.commit()
            db.refresh(solicitud)
    except HTTPException:
        upsert_horas.es_cambio_turno = False
        db.rollback()
        raise
    except SQLAlchemyError as e:
        upsert_horas.es_cambio_turno = False
        db.rollback()
        raise HTTPException(status_code=500, detail="Error al aprobar solicitud")

    return solicitud


@router.delete("/{solicitud_id}", response_model=None)
def eliminar_solicitud(solicitud_id: int, db: Session = Depends(get_db)):
    solicitud = db.query(SolicitudMotivo).filter(SolicitudMotivo.id == solicitud_id).first()
    if not solicitud:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    tipo = solicitud.tipo
    agente_id = solicitud.agente_id
    db.delete(solicitud)
    db.commit()
    register_audit_event(
        db,
        None,
        "SOLICITUD_ELIMINADA",
        f"id={solicitud_id}, tipo={tipo}, agente_id={agente_id}",
    )
    return {"detail": "Solicitud eliminada"}
