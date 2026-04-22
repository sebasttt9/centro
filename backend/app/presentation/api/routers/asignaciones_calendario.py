from datetime import date, timedelta
import calendar

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.infrastructure.db.database import get_db
from app.infrastructure.db.retry import retry_on_deadlock
from app.infrastructure.security.jwt import require_admin_user
from app.infrastructure.security.audit import register_audit_event
from app.domain.models.agente import Agente
from app.domain.models.asignacion_calendario import AsignacionCalendario
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.cambio_turno import CambioTurno
from app.domain.models.solicitudes_motivo import SolicitudMotivo
from app.domain.models.resumen_motivo import ResumenMotivo
from app.domain.models.acumulado_anual import AcumuladoAnual
from app.domain.models.meta_acumulado_anual import MetaAcumuladoAnual
from app.domain.schemas.asignacion_calendario import (
    AsignacionCalendarioCreate,
    AsignacionCalendarioRead,
)
from app.domain.services.calendar_modules import (
    BASE_CALENDAR_MODULES,
    DEFAULT_CALENDAR_MODULE,
    modules_are_compatible,
    normalize_calendar_module,
    parse_enabled_modules,
    serialize_enabled_modules,
)
from app.settings import settings


router = APIRouter(
    prefix="/asignaciones-calendario",
    tags=["asignaciones-calendario"],
    dependencies=[Depends(require_admin_user)],
)


CALENDAR_VISUAL_CONFIG = {
    "turnos": {"codigo": "TUR", "color": "#1F6FEB"},
    "sobretiempos": {"codigo": "SOB", "color": "#0EA5E9"},
    "subsistencias": {"codigo": "SUB", "color": "#0369A1"},
    "vacaciones": {"codigo": "VAC", "color": "#2DA44E"},
    "bitacora": {"codigo": "BIT", "color": "#8957E5"},
    "reclamos_en_linea": {"codigo": "REC", "color": "#BF8700"},
    "servicios_en_linea": {"codigo": "SER", "color": "#D1242F"},
}

SHIFT_CLASSES = ("4-2", "5-2")


def _add_one_month(value: date) -> date:
    year = value.year + (1 if value.month == 12 else 0)
    month = 1 if value.month == 12 else value.month + 1
    last_day = calendar.monthrange(year, month)[1]
    day = min(value.day, last_day)
    return date(year, month, day)


def _block_next_start(block_start: date) -> date:
    return _add_one_month(block_start) + timedelta(weeks=8)


def _block_end(block_start: date) -> date:
    return _block_next_start(block_start) - timedelta(days=1)


def _toggle_shift_class(clase: str) -> str:
    return "5-2" if clase == "4-2" else "4-2"


def _resolve_expected_shift_class(db: Session, agente_id: int, modulo: str, fecha_inicio: date) -> tuple[str | None, date | None]:
    reglas = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == agente_id,
            AsignacionCalendario.modulo_calendario == modulo,
            AsignacionCalendario.clase_turno.in_(SHIFT_CLASSES),
        )
        .order_by(AsignacionCalendario.fecha_inicio.asc(), AsignacionCalendario.id.asc())
        .all()
    )

    if not reglas:
        return None, None

    seed = reglas[0]
    clase = seed.clase_turno
    current_start = seed.fecha_inicio

    while fecha_inicio >= _block_next_start(current_start):
        current_start = _block_next_start(current_start)
        clase = _toggle_shift_class(clase)

    return clase, current_start


def _infer_shift_class_from_history(db: Session, agente_id: int, modulo: str, fecha_inicio: date) -> str:
    esperada, _ = _resolve_expected_shift_class(db, agente_id, modulo, fecha_inicio)
    return esperada or "4-2"


@router.get("", response_model=list[AsignacionCalendarioRead])
@router.get("/", response_model=list[AsignacionCalendarioRead])
def listar_asignaciones_calendario(
    agente_id: int | None = Query(None),
    modulo_calendario: str | None = Query(None),
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    solo_activas: bool = Query(True),
    db: Session = Depends(get_db),
):
    query = db.query(AsignacionCalendario)

    if agente_id is not None:
        query = query.filter(AsignacionCalendario.agente_id == agente_id)

    if modulo_calendario:
        query = query.filter(
            AsignacionCalendario.modulo_calendario == normalize_calendar_module(modulo_calendario)
        )

    if solo_activas:
        query = query.filter(AsignacionCalendario.activo == True)

    if anio is not None and mes is not None:
        inicio_mes = date(anio, mes, 1)
        fin_mes = date(anio, mes, calendar.monthrange(anio, mes)[1])
        query = query.filter(
            AsignacionCalendario.fecha_inicio <= fin_mes,
            AsignacionCalendario.fecha_fin >= inicio_mes,
        )

    return query.order_by(AsignacionCalendario.fecha_inicio.desc()).all()


@router.post("", response_model=AsignacionCalendarioRead)
@router.post("/", response_model=AsignacionCalendarioRead)
@retry_on_deadlock(max_retries=3, backoff_factor=0.1)
def crear_asignacion_calendario(payload: AsignacionCalendarioCreate, db: Session = Depends(get_db)):
    modulo = normalize_calendar_module(payload.modulo_calendario)

    agente = db.query(Agente).filter(Agente.id == payload.agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")

    habilitados = parse_enabled_modules(getattr(agente, "calendarios_habilitados", None))
    if modulo not in habilitados:
        habilitados.append(modulo)
        agente.calendarios_habilitados = serialize_enabled_modules(habilitados)

    visual = CALENDAR_VISUAL_CONFIG.get(modulo, {"codigo": "MOD", "color": "#6E7781"})
    codigo = (payload.codigo_identificacion or visual["codigo"]).upper()
    color = (payload.color_identificacion or visual["color"]).strip()

    hoy = date.today()
    fecha_inicio = payload.fecha_inicio or date(hoy.year, hoy.month, 1)

    if payload.fecha_fin is not None:
        fecha_fin = payload.fecha_fin
    else:
        # Sin fecha_fin explícita, solo para 4-2/5-2 se usa el bloque 1 mes + 8 semanas.
        if payload.clase_turno in SHIFT_CLASSES:
            fecha_fin = _block_end(fecha_inicio)
        # Base modules use the 1 month + 8 weeks block by default; other modules default to end-of-month.
        elif modulo in BASE_CALENDAR_MODULES:
            fecha_fin = _block_end(fecha_inicio)
        else:
            last_day = calendar.monthrange(fecha_inicio.year, fecha_inicio.month)[1]
            fecha_fin = date(fecha_inicio.year, fecha_inicio.month, last_day)
    if fecha_fin < fecha_inicio:
        raise HTTPException(status_code=400, detail="La fecha fin no puede ser menor que la fecha inicio")

    solape_incompatible = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == payload.agente_id,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.modulo_calendario.notin_(tuple(BASE_CALENDAR_MODULES)),
            AsignacionCalendario.modulo_calendario != modulo,
            AsignacionCalendario.fecha_inicio <= fecha_fin,
            AsignacionCalendario.fecha_fin >= fecha_inicio,
        )
        .all()
    )
    for regla in solape_incompatible:
        if not modules_are_compatible(modulo, regla.modulo_calendario):
            raise HTTPException(
                status_code=409,
                detail=(
                    "No se puede asignar otro calendario en fechas superpuestas: "
                    f"conflicto con {regla.modulo_calendario}"
                ),
            )

    clase_esperada, _ = _resolve_expected_shift_class(db, payload.agente_id, modulo, fecha_inicio)

    if payload.clase_turno in SHIFT_CLASSES:
        if clase_esperada and payload.clase_turno != clase_esperada:
            raise HTTPException(
                status_code=409,
                detail=f"La clase histórica no coincide; le corresponde {clase_esperada}",
            )
        clase_turno = payload.clase_turno
    else:
        clase_turno = clase_esperada or "4-2"

    (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == payload.agente_id,
            AsignacionCalendario.modulo_calendario == modulo,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.fecha_inicio <= fecha_fin,
            AsignacionCalendario.fecha_fin >= fecha_inicio,
        )
        .update({"activo": False}, synchronize_session=False)
    )

    nueva = AsignacionCalendario(
        agente_id=payload.agente_id,
        modulo_calendario=modulo,
        clase_turno=clase_turno,
        codigo_identificacion=codigo,
        color_identificacion=color,
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        activo=payload.activo,
    )

    db.add(nueva)
    db.commit()
    db.refresh(nueva)
    register_audit_event(
        db,
        None,
        "ASIGNACION_CALENDARIO_CREADA",
        (
            f"agente_id={nueva.agente_id}, modulo={nueva.modulo_calendario}, "
            f"inicio={nueva.fecha_inicio}, fin={nueva.fecha_fin}"
        ),
    )
    return nueva


@router.delete("/desasignar")
def desasignar_calendario_mes(
    agente_id: int = Query(...),
    modulo_calendario: str = Query(...),
    anio: int = Query(...),
    mes: int = Query(...),
    eliminar_base: bool = Query(False),
    reset_historico: bool = Query(False),
    db: Session = Depends(get_db),
):
    modulo = normalize_calendar_module(modulo_calendario)
    if modulo in BASE_CALENDAR_MODULES and not eliminar_base:
        return {
            "ok": True,
            "detail": "No-op: los calendarios base no requieren desasignación explícita",
            "agente_id": agente_id,
            "modulo_calendario": modulo,
            "anio": anio,
            "mes": mes,
            "reglas_desactivadas": 0,
        }

    if mes < 1 or mes > 12:
        raise HTTPException(status_code=400, detail="Mes inválido")

    inicio_mes = date(anio, mes, 1)
    fin_mes = date(anio, mes, calendar.monthrange(anio, mes)[1])

    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")

    if reset_historico:
        eliminadas = (
            db.query(AsignacionCalendario)
            .filter(
                AsignacionCalendario.agente_id == agente_id,
                AsignacionCalendario.modulo_calendario == modulo,
                AsignacionCalendario.fecha_fin >= inicio_mes,
            )
            .delete(synchronize_session=False)
        )
        reglas_desactivadas = eliminadas
    else:
        reglas = (
            db.query(AsignacionCalendario)
            .filter(
                AsignacionCalendario.agente_id == agente_id,
                AsignacionCalendario.modulo_calendario == modulo,
                AsignacionCalendario.activo == True,
                AsignacionCalendario.fecha_inicio <= fin_mes,
                AsignacionCalendario.fecha_fin >= inicio_mes,
            )
            .all()
        )

        if not reglas:
            db.commit()
            return {
                "ok": True,
                "detail": "No-op: no existía asignación activa para ese período",
                "agente_id": agente_id,
                "modulo_calendario": modulo,
                "anio": anio,
                "mes": mes,
                "reglas_desactivadas": 0,
            }

        for regla in reglas:
            regla.activo = False
        reglas_desactivadas = len(reglas)

    if reset_historico:
        horas_limpiadas = (
            db.query(HorasMensuales)
            .filter(
                HorasMensuales.agente_id == agente_id,
                HorasMensuales.modulo_calendario == modulo,
                or_(
                    HorasMensuales.anio > anio,
                    and_(HorasMensuales.anio == anio, HorasMensuales.mes >= mes),
                ),
            )
            .delete(synchronize_session=False)
        )
    else:
        horas_limpiadas = (
            db.query(HorasMensuales)
            .filter(
                HorasMensuales.agente_id == agente_id,
                HorasMensuales.modulo_calendario == modulo,
                HorasMensuales.anio == anio,
                HorasMensuales.mes == mes,
            )
            .delete(synchronize_session=False)
        )

    existe_turnos = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == agente_id,
            AsignacionCalendario.modulo_calendario == DEFAULT_CALENDAR_MODULE,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.fecha_inicio <= fin_mes,
            AsignacionCalendario.fecha_fin >= inicio_mes,
        )
        .first()
    )

    if not existe_turnos and not reset_historico and modulo not in BASE_CALENDAR_MODULES:
        clase_turnos = _infer_shift_class_from_history(db, agente_id, DEFAULT_CALENDAR_MODULE, inicio_mes)
        visual = CALENDAR_VISUAL_CONFIG[DEFAULT_CALENDAR_MODULE]
        nueva_turnos = AsignacionCalendario(
            agente_id=agente_id,
            modulo_calendario=DEFAULT_CALENDAR_MODULE,
            clase_turno=clase_turnos,
            codigo_identificacion=visual["codigo"],
            color_identificacion=visual["color"],
            fecha_inicio=inicio_mes,
            fecha_fin=fin_mes,
            activo=True,
        )
        db.add(nueva_turnos)

    db.commit()
    register_audit_event(
        db,
        None,
        "ASIGNACION_CALENDARIO_DESASIGNADA",
        (
            f"agente_id={agente_id}, modulo={modulo}, anio={anio}, mes={mes}, "
            f"reset_historico={reset_historico}, reglas={reglas_desactivadas}, horas={horas_limpiadas}"
        ),
    )
    return {
        "ok": True,
        "detail": (
            "Asignación eliminada sin restaurar histórico"
            if reset_historico
            else "Asignación eliminada y operador restaurado a turnos para el mes seleccionado"
        ),
        "agente_id": agente_id,
        "modulo_calendario": modulo,
        "anio": anio,
        "mes": mes,
        "reglas_desactivadas": reglas_desactivadas,
        "horas_limpiadas": horas_limpiadas,
    }


@router.post("/reset-operativo")
def reset_operativo_backend(
    _admin_user=Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    if not settings.ENABLE_RESET_OPERATIVO:
        raise HTTPException(status_code=403, detail="reset-operativo deshabilitado en este entorno")
    cambios_eliminados = db.query(CambioTurno).delete(synchronize_session=False)
    solicitudes_eliminadas = db.query(SolicitudMotivo).delete(synchronize_session=False)
    reglas_eliminadas = (
        db.query(AsignacionCalendario)
        .filter(AsignacionCalendario.modulo_calendario != DEFAULT_CALENDAR_MODULE)
        .delete(synchronize_session=False)
    )
    resumen_eliminado = db.query(ResumenMotivo).delete(synchronize_session=False)
    acumulado_eliminado = db.query(AcumuladoAnual).delete(synchronize_session=False)
    metas_eliminadas = db.query(MetaAcumuladoAnual).delete(synchronize_session=False)
    db.commit()
    register_audit_event(
        db,
        _admin_user,
        "RESET_OPERATIVO",
        (
            f"cambios_turno={cambios_eliminados}, solicitudes={solicitudes_eliminadas}, "
            f"asignaciones_no_turnos={reglas_eliminadas}, resumen_motivo={resumen_eliminado}, "
            f"acumulado_anual={acumulado_eliminado}, metas_anuales={metas_eliminadas}"
        ),
    )
    return {
        "ok": True,
        "cambios_turno": cambios_eliminados,
        "solicitudes": solicitudes_eliminadas,
        "asignaciones_no_turnos": reglas_eliminadas,
        "resumen_motivo": resumen_eliminado,
        "acumulado_anual": acumulado_eliminado,
        "metas_anuales": metas_eliminadas,
    }
