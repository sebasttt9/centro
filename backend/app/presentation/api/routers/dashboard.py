

from fastapi import APIRouter, HTTPException, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.turno import Turno
from app.domain.models.solicitudes_motivo import SolicitudMotivo
from app.domain.models.agente import Agente
from app.domain.models.meta_acumulado_anual import MetaAcumuladoAnual
from app.domain.services.calendar_modules import normalize_calendar_module
from app.settings import settings
from app.domain.schemas.solicitudes_motivo import SolicitudEstado
from collections import defaultdict
from datetime import time
import calendar
from datetime import datetime

router = APIRouter(prefix="/dashboard", tags=["dashboard"], dependencies=[Depends(get_current_user)])

METRICAS_MODULOS_EXCLUIDOS_SUBSISTENCIA = {"vacaciones", "sobretiempos", "subsistencias"}
METRICAS_MODULOS_EXCLUIDOS_GENERAL = {"supervisores"}


class MetaAcumuladoPayload(BaseModel):
    meta_anual_horas: float = Field(gt=0)
    limite_multiplicador: float = Field(default=1.2, ge=1)
    umbral_riesgo: float = Field(default=1.1, ge=1)
    activo: bool = True


def _ensure_metas_table(db: Session):
    MetaAcumuladoAnual.__table__.create(bind=db.bind, checkfirst=True)

def _hours_to_hms(hours_value: float) -> str:
    total_seconds = int(round((hours_value or 0) * 3600))
    sign = "-" if total_seconds < 0 else ""
    total_seconds = abs(total_seconds)
    hh = total_seconds // 3600
    mm = (total_seconds % 3600) // 60
    ss = total_seconds % 60
    return f"{sign}{hh:02d}:{mm:02d}:{ss:02d}"


def _round_hours(value: float) -> float:
    return round(float(value or 0), 2)


def _build_metricas_totales_empty() -> dict:
    return {
        "total_horas_extras": 0.0,
        "total_horas_suplementarias": 0.0,
        "total_horas_100": 0.0,
        "total_horas_50": 0.0,
        "total_horas_nocturnas": 0.0,
        "total_horas_25": 0.0,
        "total_sobretiempos_mes": 0.0,
        "total_dias_trabajados": 0,
        "total_dias_cobrados_subsistencias": 0,
        "total_subsistencias_dolares": 0.0,
        "subsistencia_valor_por_turno": float(settings.SUBSISTENCIA_VALOR_POR_TURNO),
    }


@router.get("/metricas-operativas")
def get_metricas_operativas(
    anio: int = Query(...),
    mes: int = Query(...),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(
            HorasMensuales.agente_id,
            Agente.nombre,
            Agente.apellido,
            HorasMensuales.dia,
            HorasMensuales.modulo_calendario,
            HorasMensuales.turno_id,
            HorasMensuales.subsistencia_invalida,
            HorasMensuales.horas_extras,
            HorasMensuales.horas_suplementarias,
            HorasMensuales.horas_100,
            HorasMensuales.horas_50,
            HorasMensuales.horas_nocturnas,
            HorasMensuales.horas_25,
        )
        .join(Agente, Agente.id == HorasMensuales.agente_id)
        .filter(HorasMensuales.anio == anio, HorasMensuales.mes == mes)
        .filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
        .all()
    )

    if not rows:
        return {
            "anio": anio,
            "mes": mes,
            "filas": [],
            "totales": _build_metricas_totales_empty(),
        }

    stats_por_agente: dict[int, dict] = {}
    subsistencia_valor = float(settings.SUBSISTENCIA_VALOR_POR_TURNO)

    for (
        agente_id,
        nombre,
        apellido,
        dia,
        modulo_calendario,
        turno_id,
        subsistencia_invalida,
        horas_extras,
        horas_suplementarias,
        horas_100,
        horas_50,
        horas_nocturnas,
        horas_25,
    ) in rows:
        agente_id_int = int(agente_id)
        stat = stats_por_agente.setdefault(
            agente_id_int,
            {
                "agente_id": agente_id_int,
                "nombre": f"{(nombre or '').strip()} {(apellido or '').strip()}".strip(),
                "total_horas_extras": 0.0,
                "total_horas_suplementarias": 0.0,
                "total_horas_100": 0.0,
                "total_horas_50": 0.0,
                "total_horas_nocturnas": 0.0,
                "total_horas_25": 0.0,
                "dias_trabajados": set(),
                "dias_subsistencia_invalida": set(),
            },
        )

        stat["total_horas_extras"] += float(horas_extras or 0)
        stat["total_horas_suplementarias"] += float(horas_suplementarias or 0)
        stat["total_horas_100"] += float(horas_100 or 0)
        stat["total_horas_50"] += float(horas_50 or 0)
        stat["total_horas_nocturnas"] += float(horas_nocturnas or 0)
        stat["total_horas_25"] += float(horas_25 or 0)

        modulo = str(modulo_calendario or "").strip()
        if turno_id is not None and modulo not in METRICAS_MODULOS_EXCLUIDOS_SUBSISTENCIA:
            dia_int = int(dia or 0)
            if dia_int > 0:
                stat["dias_trabajados"].add(dia_int)
                if bool(subsistencia_invalida):
                    stat["dias_subsistencia_invalida"].add(dia_int)

    filas = []
    totales = _build_metricas_totales_empty()

    for stat in sorted(stats_por_agente.values(), key=lambda item: item["nombre"].lower()):
        dias_trabajados_set = stat["dias_trabajados"]
        dias_invalida_set = stat["dias_subsistencia_invalida"]
        dias_trabajados = len(dias_trabajados_set)
        dias_cobrados_subsistencias = max(0, dias_trabajados - len(dias_trabajados_set.intersection(dias_invalida_set)))

        total_horas_extras = _round_hours(stat["total_horas_extras"])
        total_horas_suplementarias = _round_hours(stat["total_horas_suplementarias"])
        total_horas_100 = _round_hours(stat["total_horas_100"])
        total_horas_50 = _round_hours(stat["total_horas_50"])
        total_horas_nocturnas = _round_hours(stat["total_horas_nocturnas"])
        total_horas_25 = _round_hours(stat["total_horas_25"])
        total_sobretiempos_mes = _round_hours(total_horas_100 + total_horas_50 + total_horas_25)
        total_subsistencias_dolares = _round_hours(dias_cobrados_subsistencias * subsistencia_valor)

        fila = {
            "agente_id": stat["agente_id"],
            "nombre": stat["nombre"],
            "total_horas_extras": total_horas_extras,
            "total_horas_extras_hms": _hours_to_hms(total_horas_extras),
            "total_horas_suplementarias": total_horas_suplementarias,
            "total_horas_suplementarias_hms": _hours_to_hms(total_horas_suplementarias),
            "total_horas_100": total_horas_100,
            "total_horas_100_hms": _hours_to_hms(total_horas_100),
            "total_horas_50": total_horas_50,
            "total_horas_50_hms": _hours_to_hms(total_horas_50),
            "total_horas_nocturnas": total_horas_nocturnas,
            "total_horas_nocturnas_hms": _hours_to_hms(total_horas_nocturnas),
            "total_horas_25": total_horas_25,
            "total_horas_25_hms": _hours_to_hms(total_horas_25),
            "total_sobretiempos_mes": total_sobretiempos_mes,
            "total_sobretiempos_mes_hms": _hours_to_hms(total_sobretiempos_mes),
            "dias_trabajados": dias_trabajados,
            "dias_cobrados_subsistencias": dias_cobrados_subsistencias,
            "total_subsistencias_dolares": total_subsistencias_dolares,
            "subsistencia_valor_por_turno": subsistencia_valor,
        }
        filas.append(fila)

        totales["total_horas_extras"] += total_horas_extras
        totales["total_horas_suplementarias"] += total_horas_suplementarias
        totales["total_horas_100"] += total_horas_100
        totales["total_horas_50"] += total_horas_50
        totales["total_horas_nocturnas"] += total_horas_nocturnas
        totales["total_horas_25"] += total_horas_25
        totales["total_sobretiempos_mes"] += total_sobretiempos_mes
        totales["total_dias_trabajados"] += dias_trabajados
        totales["total_dias_cobrados_subsistencias"] += dias_cobrados_subsistencias
        totales["total_subsistencias_dolares"] += total_subsistencias_dolares

    totales["total_horas_extras"] = _round_hours(totales["total_horas_extras"])
    totales["total_horas_suplementarias"] = _round_hours(totales["total_horas_suplementarias"])
    totales["total_horas_100"] = _round_hours(totales["total_horas_100"])
    totales["total_horas_50"] = _round_hours(totales["total_horas_50"])
    totales["total_horas_nocturnas"] = _round_hours(totales["total_horas_nocturnas"])
    totales["total_horas_25"] = _round_hours(totales["total_horas_25"])
    totales["total_sobretiempos_mes"] = _round_hours(totales["total_sobretiempos_mes"])
    totales["total_subsistencias_dolares"] = _round_hours(totales["total_subsistencias_dolares"])

    totales["total_horas_extras_hms"] = _hours_to_hms(totales["total_horas_extras"])
    totales["total_horas_suplementarias_hms"] = _hours_to_hms(totales["total_horas_suplementarias"])
    totales["total_horas_100_hms"] = _hours_to_hms(totales["total_horas_100"])
    totales["total_horas_50_hms"] = _hours_to_hms(totales["total_horas_50"])
    totales["total_horas_nocturnas_hms"] = _hours_to_hms(totales["total_horas_nocturnas"])
    totales["total_horas_25_hms"] = _hours_to_hms(totales["total_horas_25"])
    totales["total_sobretiempos_mes_hms"] = _hours_to_hms(totales["total_sobretiempos_mes"])

    filas.sort(key=lambda item: item["total_sobretiempos_mes"], reverse=True)

    return {
        "anio": anio,
        "mes": mes,
        "filas": filas,
        "totales": totales,
    }

# 1. Resumen mensual
@router.get("/resumen-mensual")
def get_resumen_mensual(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    db: Session = Depends(get_db)
):
    query = db.query(HorasMensuales)
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    if mes is not None:
        query = query.filter(HorasMensuales.mes == mes)
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))

    total_horas_extras = query.with_entities(func.sum(HorasMensuales.horas_extras)).scalar() or 0
    total_horas_sobretiempos = (
        query.filter(HorasMensuales.modulo_calendario == "sobretiempos")
        .with_entities(
            func.sum(
                func.coalesce(HorasMensuales.horas_extras, 0)
                + func.coalesce(HorasMensuales.horas_suplementarias, 0)
                + func.coalesce(HorasMensuales.horas_100, 0)
                + func.coalesce(HorasMensuales.horas_50, 0)
                + func.coalesce(HorasMensuales.horas_nocturnas, 0)
                + func.coalesce(HorasMensuales.horas_25, 0)
            )
        ).scalar()
        or 0
    )
    total_horas_supervisores = 0.0

    total_horas_para_costo = (
        query.with_entities(
            func.sum(
                func.coalesce(HorasMensuales.horas_extras, 0)
                + func.coalesce(HorasMensuales.horas_suplementarias, 0)
                + func.coalesce(HorasMensuales.horas_100, 0)
                + func.coalesce(HorasMensuales.horas_50, 0)
                + func.coalesce(HorasMensuales.horas_nocturnas, 0)
                + func.coalesce(HorasMensuales.horas_25, 0)
            )
        ).scalar()
        or 0
    )
    total_horas_operadores = float(max(0.0, float(total_horas_para_costo) - total_horas_supervisores))

    valor_hora_referencial = 6.74
    total_costo_mensual = float(total_horas_para_costo) * valor_hora_referencial

    return {
        "total_horas_extras": float(total_horas_extras),
        "total_horas_extras_hms": _hours_to_hms(float(total_horas_extras)),
        "total_horas_sobretiempos": float(total_horas_sobretiempos),
        "total_horas_sobretiempos_hms": _hours_to_hms(float(total_horas_sobretiempos)),
        "total_horas_supervisores": float(total_horas_supervisores),
        "total_horas_supervisores_hms": _hours_to_hms(float(total_horas_supervisores)),
        "total_horas_operadores": float(total_horas_operadores),
        "total_horas_operadores_hms": _hours_to_hms(float(total_horas_operadores)),
        "total_horas_calculadas": float(total_horas_para_costo),
        "total_horas_calculadas_hms": _hours_to_hms(float(total_horas_para_costo)),
        "total_costo_mensual": float(total_costo_mensual)
    }

def _time_to_minutes(value: time) -> int:
    return (value.hour * 60) + value.minute


def _minutes_between(start_time: time, end_time: time) -> int:
    start = _time_to_minutes(start_time)
    end = _time_to_minutes(end_time)
    if end <= start:
        end += 24 * 60
    return end - start


def _overlap_minutes(start: int, end: int, window_start: int, window_end: int) -> int:
    left = max(start, window_start)
    right = min(end, window_end)
    return max(0, right - left)


def _night_minutes_for_shift(start_time: time, end_time: time) -> int:
    start = _time_to_minutes(start_time)
    end = _time_to_minutes(end_time)
    if end <= start:
        end += 24 * 60

    night_start = 22 * 60
    night_end_next = (24 * 60) + (6 * 60)

    total = _overlap_minutes(start, end, night_start, 24 * 60)
    total += _overlap_minutes(start, end, 24 * 60, night_end_next)

    if start < 6 * 60:
        shifted_start = start + 24 * 60
        shifted_end = end + 24 * 60
        total += _overlap_minutes(shifted_start, shifted_end, night_start, 24 * 60)
        total += _overlap_minutes(shifted_start, shifted_end, 24 * 60, night_end_next)

    return total

# 2. Ranking de agentes por horas nocturnas
@router.get("/ranking-nocturnas")
def get_ranking_nocturnas(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    modulo_calendario: str | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            HorasMensuales.agente_id,
            Agente.nombre,
            Agente.apellido,
            Turno.hora_inicio,
            Turno.hora_fin,
            Turno.codigo,
            Turno.nombre,
        )
        .join(Turno, Turno.id == HorasMensuales.turno_id)
        .join(Agente, Agente.id == HorasMensuales.agente_id)
        .filter(HorasMensuales.turno_id.isnot(None))
        .filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
    )
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    if mes is not None:
        query = query.filter(HorasMensuales.mes == mes)
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
    if modulo_calendario:
        modulo_normalizado = normalize_calendar_module(modulo_calendario)
        if modulo_normalizado in METRICAS_MODULOS_EXCLUIDOS_GENERAL:
            return []
        query = query.filter(HorasMensuales.modulo_calendario == modulo_normalizado)

    rows = query.all()

    total_night_by_agent = defaultdict(float)
    shifts_by_agent = defaultdict(int)
    agente_display_by_id: dict[int, str] = {}

    for agente_id, agente_nombre, agente_apellido, hora_inicio, hora_fin, codigo, nombre in rows:
        nombre_completo = f"{(agente_nombre or '').strip()} {(agente_apellido or '').strip()}".strip()
        agente_display_by_id[agente_id] = nombre_completo
        codigo_turno = (codigo or "").upper()
        nombre_turno = (nombre or "").lower()
        if codigo_turno == "V" or "vacacion" in nombre_turno:
            continue
        if not hora_inicio or not hora_fin:
            continue
        night_minutes = _night_minutes_for_shift(hora_inicio, hora_fin)
        if night_minutes <= 0:
            continue
        total_night_by_agent[agente_id] += night_minutes / 60.0
        shifts_by_agent[agente_id] += 1

    result = []
    for ag_id, total_night in total_night_by_agent.items():
        total_turnos = shifts_by_agent.get(ag_id, 0)
        promedio_nocturno = (total_night / total_turnos) if total_turnos else 0
        result.append(
            {
                "agente_id": ag_id,
                "nombre": agente_display_by_id.get(ag_id, ''),
                "horas_nocturnas": round(promedio_nocturno, 2),
                "horas_nocturnas_hms": _hours_to_hms(round(promedio_nocturno, 2)),
                "promedio_horas_nocturnas": round(promedio_nocturno, 2),
                "promedio_horas_nocturnas_hms": _hours_to_hms(round(promedio_nocturno, 2)),
                "total_horas_nocturnas": round(total_night, 2),
                "total_horas_nocturnas_hms": _hours_to_hms(round(total_night, 2)),
                "turnos_asignados": total_turnos,
            }
        )

    result.sort(key=lambda x: x["promedio_horas_nocturnas"], reverse=True)
    return result[:10]


@router.get("/ranking-turnos")
def get_ranking_turnos(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    modulo_calendario: str | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            Turno.id,
            Turno.codigo,
            Turno.nombre,
            Turno.hora_inicio,
            Turno.hora_fin,
        )
        .join(HorasMensuales, HorasMensuales.turno_id == Turno.id)
        .filter(HorasMensuales.turno_id.isnot(None))
        .filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
    )

    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    if mes is not None:
        query = query.filter(HorasMensuales.mes == mes)
    if modulo_calendario:
        query = query.filter(HorasMensuales.modulo_calendario == normalize_calendar_module(modulo_calendario))

    rows = query.all()

    total_hours_by_shift = defaultdict(float)
    count_by_shift = defaultdict(int)
    shift_meta: dict[int, dict] = {}

    for turno_id, codigo, nombre, hora_inicio, hora_fin in rows:
        codigo_turno = (codigo or "").upper()
        nombre_turno = (nombre or "").lower()
        if codigo_turno == "V" or "vacacion" in nombre_turno:
            continue
        if not hora_inicio or not hora_fin:
            continue
        shift_meta[turno_id] = {
            "codigo": codigo,
            "nombre": nombre,
        }
        worked_hours = _minutes_between(hora_inicio, hora_fin) / 60.0
        total_hours_by_shift[turno_id] += worked_hours
        count_by_shift[turno_id] += 1

    result = []
    for turno_id, total in total_hours_by_shift.items():
        cantidad = count_by_shift.get(turno_id, 0)
        promedio = (total / cantidad) if cantidad else 0
        meta = shift_meta.get(turno_id, {})
        result.append(
            {
                "turno_id": turno_id,
                "codigo": meta.get("codigo", ""),
                "nombre": meta.get("nombre", ""),
                "total_asignaciones": cantidad,
                "total_horas": round(total, 2),
                "total_horas_hms": _hours_to_hms(round(total, 2)),
                "promedio_horas": round(promedio, 2),
                "promedio_horas_hms": _hours_to_hms(round(promedio, 2)),
            }
        )

    result.sort(key=lambda x: x["total_asignaciones"], reverse=True)
    return result[:10]


@router.get("/ranking-modulos")
def get_ranking_modulos(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    db: Session = Depends(get_db)
):
    modulos_objetivo = [
        "bitacora",
        "reclamos_en_linea",
        "servicios_en_linea",
        "vacaciones",
        "sobretiempos",
    ]
    query = (
        db.query(
            HorasMensuales.modulo_calendario,
            HorasMensuales.agente_id,
            Agente.nombre,
            Agente.apellido,
            func.sum(
                func.coalesce(HorasMensuales.horas_extras, 0)
                + func.coalesce(HorasMensuales.horas_suplementarias, 0)
                + func.coalesce(HorasMensuales.horas_100, 0)
                + func.coalesce(HorasMensuales.horas_50, 0)
                + func.coalesce(HorasMensuales.horas_nocturnas, 0)
                + func.coalesce(HorasMensuales.horas_25, 0)
            ).label("total_horas")
        )
        .join(Agente, Agente.id == HorasMensuales.agente_id)
    )
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    if mes is not None:
        query = query.filter(HorasMensuales.mes == mes)
    query = query.filter(HorasMensuales.modulo_calendario.in_(modulos_objetivo))
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))

    rows = (
        query.group_by(
            HorasMensuales.modulo_calendario,
            HorasMensuales.agente_id,
            Agente.nombre,
            Agente.apellido,
        )
        .all()
    )

    modulo_map = {
        modulo: {
            "modulo": modulo,
            "operadores_ids": set(),
            "top": None,
            "total_horas_modulo": 0.0,
        }
        for modulo in modulos_objetivo
    }
    for modulo, agente_id, nombre, apellido, total_horas in rows:
        if not modulo:
            continue
        entry = modulo_map.setdefault(
            modulo,
            {
                "modulo": modulo,
                "operadores_ids": set(),
                "top": None,
                "total_horas_modulo": 0.0,
            },
        )
        horas = float(total_horas or 0)
        entry["operadores_ids"].add(agente_id)
        entry["total_horas_modulo"] += horas
        nombre_completo = f"{(nombre or '').strip()} {(apellido or '').strip()}".strip()
        if entry["top"] is None or horas > entry["top"]["total_horas"]:
            entry["top"] = {
                "agente_id": agente_id,
                "nombre": nombre_completo,
                "total_horas": horas,
                "total_horas_hms": _hours_to_hms(horas),
            }

    result = []
    for _, value in modulo_map.items():
        top = value["top"] or {
            "agente_id": None,
            "nombre": "",
            "total_horas": 0.0,
            "total_horas_hms": _hours_to_hms(0),
        }
        result.append(
            {
                "modulo": value["modulo"],
                "operadores_asignados": len(value["operadores_ids"]),
                "operador_top": top,
                "total_horas_modulo": round(value["total_horas_modulo"], 2),
                "total_horas_modulo_hms": _hours_to_hms(round(value["total_horas_modulo"], 2)),
            }
        )

    result.sort(key=lambda x: (x["operadores_asignados"], x["total_horas_modulo"]), reverse=True)
    return result


@router.get("/notificaciones")
def get_notificaciones_dashboard(
    db: Session = Depends(get_db),
):
    pendientes = (
        db.query(
            SolicitudMotivo.modulo_calendario,
            func.count(SolicitudMotivo.id).label("total"),
        )
        .filter(SolicitudMotivo.estado == SolicitudEstado.PENDIENTE)
        .group_by(SolicitudMotivo.modulo_calendario)
        .all()
    )

    items = [
        {
            "tipo": "solicitud_pendiente",
            "modulo": (modulo or "turnos"),
            "total": int(total or 0),
        }
        for modulo, total in pendientes
    ]
    total = sum(item["total"] for item in items)

    return {
        "total": total,
        "items": sorted(items, key=lambda item: item["total"], reverse=True),
    }


@router.get("/comparativo-mensual")
def get_comparativo_mensual(
    anio: int | None = Query(None),
    modulo_calendario: str | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            HorasMensuales.anio,
            HorasMensuales.mes,
            Turno.hora_inicio,
            Turno.hora_fin,
            Turno.codigo,
            Turno.nombre,
        )
        .join(Turno, Turno.id == HorasMensuales.turno_id)
        .filter(HorasMensuales.turno_id.isnot(None))
    )
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
    if modulo_calendario:
        modulo_normalizado = normalize_calendar_module(modulo_calendario)
        if modulo_normalizado in METRICAS_MODULOS_EXCLUIDOS_GENERAL:
            return []
        query = query.filter(HorasMensuales.modulo_calendario == modulo_normalizado)

    rows = query.all()

    monthly_total_hours = defaultdict(float)
    monthly_count = defaultdict(int)

    for anio, mes, hora_inicio, hora_fin, codigo, nombre in rows:
        codigo_turno = (codigo or "").upper()
        nombre_turno = (nombre or "").lower()
        if codigo_turno == "V" or "vacacion" in nombre_turno:
            continue
        if not hora_inicio or not hora_fin:
            continue
        worked_hours = _minutes_between(hora_inicio, hora_fin) / 60.0
        key = (anio, mes)
        monthly_total_hours[key] += worked_hours
        monthly_count[key] += 1

    result = []
    previous_avg = None

    if anio is not None:
        for mes in range(1, 13):
            key = (anio, mes)
            total_horas = monthly_total_hours.get(key, 0.0)
            cantidad_turnos = monthly_count.get(key, 0)
            promedio_horas = (total_horas / cantidad_turnos) if cantidad_turnos else 0
            variacion = (promedio_horas - previous_avg) if previous_avg is not None else 0
            result.append(
                {
                    "anio": anio,
                    "mes": mes,
                    "total_horas": round(promedio_horas, 2),
                    "total_horas_hms": _hours_to_hms(round(promedio_horas, 2)),
                    "promedio_horas_turno": round(promedio_horas, 2),
                    "promedio_horas_turno_hms": _hours_to_hms(round(promedio_horas, 2)),
                    "total_horas_turno": round(total_horas, 2),
                    "total_horas_turno_hms": _hours_to_hms(round(total_horas, 2)),
                    "cantidad_turnos": cantidad_turnos,
                    "variacion_mes_anterior": round(variacion, 2),
                    "variacion_mes_anterior_hms": _hours_to_hms(round(variacion, 2)),
                }
            )
            previous_avg = promedio_horas
        return result

    sorted_keys = sorted(monthly_total_hours.keys())
    for key in sorted_keys:
        anio_key, mes = key
        total_horas = monthly_total_hours[key]
        cantidad_turnos = monthly_count[key]
        promedio_horas = (total_horas / cantidad_turnos) if cantidad_turnos else 0
        variacion = (promedio_horas - previous_avg) if previous_avg is not None else 0
        result.append(
            {
                "anio": anio_key,
                "mes": mes,
                "total_horas": round(promedio_horas, 2),
                "total_horas_hms": _hours_to_hms(round(promedio_horas, 2)),
                "promedio_horas_turno": round(promedio_horas, 2),
                "promedio_horas_turno_hms": _hours_to_hms(round(promedio_horas, 2)),
                "total_horas_turno": round(total_horas, 2),
                "total_horas_turno_hms": _hours_to_hms(round(total_horas, 2)),
                "cantidad_turnos": cantidad_turnos,
                "variacion_mes_anterior": round(variacion, 2),
                "variacion_mes_anterior_hms": _hours_to_hms(round(variacion, 2)),
            }
        )
        previous_avg = promedio_horas

    return result


@router.get("/comparativo-diario")
def get_comparativo_diario(
    anio: int = Query(...),
    mes: int = Query(...),
    modulo_calendario: str | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            HorasMensuales.dia,
            Turno.hora_inicio,
            Turno.hora_fin,
            Turno.codigo,
            Turno.nombre,
        )
        .join(Turno, Turno.id == HorasMensuales.turno_id)
        .filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.turno_id.isnot(None),
        )
    )
    if modulo_calendario:
        query = query.filter(HorasMensuales.modulo_calendario == normalize_calendar_module(modulo_calendario))

    rows = query.all()

    daily_total = defaultdict(float)
    daily_count = defaultdict(int)
    for dia, hora_inicio, hora_fin, codigo, nombre in rows:
        codigo_turno = (codigo or "").upper()
        nombre_turno = (nombre or "").lower()
        if codigo_turno == "V" or "vacacion" in nombre_turno:
            continue
        if not hora_inicio or not hora_fin:
            continue
        worked_hours = _minutes_between(hora_inicio, hora_fin) / 60.0
        daily_total[dia] += worked_hours
        daily_count[dia] += 1

    dias_mes = calendar.monthrange(anio, mes)[1]
    result = []
    previous_avg = None
    for dia in range(1, dias_mes + 1):
        total_horas = daily_total.get(dia, 0.0)
        cantidad_turnos = daily_count.get(dia, 0)
        promedio_horas = (total_horas / cantidad_turnos) if cantidad_turnos else 0
        variacion = (promedio_horas - previous_avg) if previous_avg is not None else 0
        result.append(
            {
                "anio": anio,
                "mes": mes,
                "dia": dia,
                "total_horas": round(promedio_horas, 2),
                "total_horas_hms": _hours_to_hms(round(promedio_horas, 2)),
                "promedio_horas_turno": round(promedio_horas, 2),
                "promedio_horas_turno_hms": _hours_to_hms(round(promedio_horas, 2)),
                "total_horas_turno": round(total_horas, 2),
                "total_horas_turno_hms": _hours_to_hms(round(total_horas, 2)),
                "cantidad_turnos": cantidad_turnos,
                "variacion_dia_anterior": round(variacion, 2),
                "variacion_dia_anterior_hms": _hours_to_hms(round(variacion, 2)),
            }
        )
        previous_avg = promedio_horas

    return result

# 4. Acumulado anual
@router.get("/acumulado-anual")
def get_acumulado_anual(anio: int | None = Query(None), db: Session = Depends(get_db)):
    _ensure_metas_table(db)
    query = db.query(
        HorasMensuales.agente_id,
        HorasMensuales.anio,
        func.sum(func.coalesce(HorasMensuales.horas_extras, 0)).label("total_horas_extras"),
        func.sum(func.coalesce(HorasMensuales.horas_suplementarias, 0)).label("total_horas_suplementarias"),
        func.sum(func.coalesce(HorasMensuales.horas_100, 0)).label("total_horas_100"),
        func.sum(func.coalesce(HorasMensuales.horas_50, 0)).label("total_horas_50"),
        func.sum(func.coalesce(HorasMensuales.horas_nocturnas, 0)).label("total_horas_nocturnas"),
        func.sum(func.coalesce(HorasMensuales.horas_25, 0)).label("total_horas_25"),
    )
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))
    rows = query.group_by(HorasMensuales.agente_id, HorasMensuales.anio).order_by(HorasMensuales.agente_id).all()

    metas_rows = (
        db.query(MetaAcumuladoAnual)
        .filter(MetaAcumuladoAnual.activo == True)
        .all()
    )
    metas_por_agente = {
        meta.agente_id: {
            "meta_anual_horas": float(meta.meta_anual_horas or settings.META_ANUAL_DEFAULT_HORAS),
            "horas_semanales": float(settings.HORAS_SEMANALES_DEFAULT),
            "limite_multiplicador": float(meta.limite_multiplicador or settings.LIMITE_ANUAL_MULTIPLICADOR),
            "umbral_riesgo": float(meta.umbral_riesgo or settings.UMBRAL_RIESGO),
        }
        for meta in metas_rows
    }

    return [
        {
            **metas_por_agente.get(
                row.agente_id,
                {
                    "meta_anual_horas": float(settings.META_ANUAL_DEFAULT_HORAS),
                    "horas_semanales": float(settings.HORAS_SEMANALES_DEFAULT),
                    "limite_multiplicador": float(settings.LIMITE_ANUAL_MULTIPLICADOR),
                    "umbral_riesgo": float(settings.UMBRAL_RIESGO),
                },
            ),
            "agente_id": row.agente_id,
            "anio": row.anio,
            "total_horas_extras": round(float(row.total_horas_extras or 0), 2),
            "total_horas_extras_hms": _hours_to_hms(round(float(row.total_horas_extras or 0), 2)),
            "total_horas_suplementarias": round(float(row.total_horas_suplementarias or 0), 2),
            "total_horas_suplementarias_hms": _hours_to_hms(round(float(row.total_horas_suplementarias or 0), 2)),
            "total_horas_100": round(float(row.total_horas_100 or 0), 2),
            "total_horas_100_hms": _hours_to_hms(round(float(row.total_horas_100 or 0), 2)),
            "total_horas_50": round(float(row.total_horas_50 or 0), 2),
            "total_horas_50_hms": _hours_to_hms(round(float(row.total_horas_50 or 0), 2)),
            "total_horas_nocturnas": round(float(row.total_horas_nocturnas or 0), 2),
            "total_horas_nocturnas_hms": _hours_to_hms(round(float(row.total_horas_nocturnas or 0), 2)),
            "total_horas_25": round(float(row.total_horas_25 or 0), 2),
            "total_horas_25_hms": _hours_to_hms(round(float(row.total_horas_25 or 0), 2)),
            "total_horas_100_sin_nocturnas": round(max(0.0, float(row.total_horas_100 or 0) - float(row.total_horas_nocturnas or 0)), 2),
            "total_horas_100_sin_nocturnas_hms": _hours_to_hms(round(max(0.0, float(row.total_horas_100 or 0) - float(row.total_horas_nocturnas or 0)), 2)),
        }
        for row in rows
    ]


@router.get("/metas-acumulado-anual")
def get_metas_acumulado_anual(db: Session = Depends(get_db)):
    _ensure_metas_table(db)
    rows = db.query(MetaAcumuladoAnual).order_by(MetaAcumuladoAnual.agente_id).all()
    return [
        {
            "agente_id": row.agente_id,
            "meta_anual_horas": float(row.meta_anual_horas or settings.META_ANUAL_DEFAULT_HORAS),
            "horas_semanales": float(settings.HORAS_SEMANALES_DEFAULT),
            "limite_multiplicador": float(row.limite_multiplicador or settings.LIMITE_ANUAL_MULTIPLICADOR),
            "umbral_riesgo": float(row.umbral_riesgo or settings.UMBRAL_RIESGO),
            "activo": bool(row.activo),
        }
        for row in rows
    ]


@router.put("/metas-acumulado-anual/{agente_id}")
def upsert_meta_acumulado_anual(
    agente_id: int,
    payload: MetaAcumuladoPayload,
    db: Session = Depends(get_db),
):
    _ensure_metas_table(db)
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")

    row = db.query(MetaAcumuladoAnual).filter(MetaAcumuladoAnual.agente_id == agente_id).first()
    if row is None:
        row = MetaAcumuladoAnual(
            agente_id=agente_id,
            meta_anual_horas=payload.meta_anual_horas,
            limite_multiplicador=payload.limite_multiplicador,
            umbral_riesgo=payload.umbral_riesgo,
            activo=payload.activo,
        )
        db.add(row)
    else:
        row.meta_anual_horas = payload.meta_anual_horas
        row.limite_multiplicador = payload.limite_multiplicador
        row.umbral_riesgo = payload.umbral_riesgo
        row.activo = payload.activo

    db.commit()
    db.refresh(row)

    return {
        "agente_id": row.agente_id,
        "meta_anual_horas": float(row.meta_anual_horas),
        "horas_semanales": float(settings.HORAS_SEMANALES_DEFAULT),
        "limite_multiplicador": float(row.limite_multiplicador),
        "umbral_riesgo": float(row.umbral_riesgo),
        "activo": bool(row.activo),
    }

@router.get("/operadores-mas-cambios")
def get_operadores_mas_cambios(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(
            SolicitudMotivo.agente_id,
            Agente.nombre,
            Agente.apellido,
            func.count(SolicitudMotivo.id).label("total_cambios"),
        )
        .join(Agente, Agente.id == SolicitudMotivo.agente_id)
        .filter(SolicitudMotivo.tipo == "cambio_turno")
        .filter(SolicitudMotivo.estado != "RECHAZADA")
        .filter((SolicitudMotivo.comentario.is_(None)) | (SolicitudMotivo.comentario != "empresa_directo"))
    )
    if anio is not None:
        query = query.filter(SolicitudMotivo.anio == anio)
    if mes is not None:
        query = query.filter(SolicitudMotivo.mes == mes)

    rows = query.group_by(SolicitudMotivo.agente_id, Agente.nombre, Agente.apellido).all()
    result = [
        {
            "agente_id": agente_id,
            "nombre": f"{(nombre or '').strip()} {(apellido or '').strip()}".strip(),
            "total_cambios": int(total_cambios or 0),
        }
        for agente_id, nombre, apellido, total_cambios in rows
    ]
    result.sort(key=lambda x: x["total_cambios"], reverse=True)
    return result[:10]


@router.get("/operadores-mas-cambios-empresa")
def get_operadores_mas_cambios_empresa(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    db: Session = Depends(get_db)
):
    query = (
        db.query(SolicitudMotivo)
        .filter(SolicitudMotivo.tipo == "cambio_turno")
        .filter(SolicitudMotivo.comentario == "empresa_directo")
        .filter(SolicitudMotivo.estado != "RECHAZADA")
    )
    if anio is not None:
        query = query.filter(SolicitudMotivo.anio == anio)
    if mes is not None:
        query = query.filter(SolicitudMotivo.mes == mes)

    cambios = query.all()
    conteo: dict[int, int] = defaultdict(int)
    for cambio in cambios:
        if cambio.agente_id:
            conteo[cambio.agente_id] += 1
        if cambio.agente_cambio_id:
            conteo[cambio.agente_cambio_id] += 1

    if not conteo:
        return []

    agentes = (
        db.query(Agente.id, Agente.nombre, Agente.apellido)
        .filter(Agente.id.in_(list(conteo.keys())))
        .all()
    )
    nombres = {
        ag_id: f"{(nombre or '').strip()} {(apellido or '').strip()}".strip()
        for ag_id, nombre, apellido in agentes
    }

    result = [
        {
            "agente_id": ag_id,
            "nombre": nombres.get(ag_id, f"Agente {ag_id}"),
            "total_cambios": total,
        }
        for ag_id, total in conteo.items()
    ]
    result.sort(key=lambda x: x["total_cambios"], reverse=True)
    return result[:10]
