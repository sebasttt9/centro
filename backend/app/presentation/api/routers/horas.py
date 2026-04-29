from fastapi import APIRouter, HTTPException, Query, Body, Depends, UploadFile, File
from sqlalchemy.orm import Session
from datetime import date, time as dt_time, timedelta
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user
from app.domain.models.agente import Agente
from app.domain.models.asignacion_calendario import AsignacionCalendario
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.turno import Turno
from sqlalchemy import func
from app.domain.schemas.horas_mensuales import HorasMensualesCreate, SobretiempoCreate, SubsistenciaInvalidaToggle
from app.domain.services.horas_utils import parse_horas_turno, calcular_bloque_horas_por_turno
from app.domain.services.calendar_modules import (
    BASE_CALENDAR_MODULES,
    CALENDAR_MODULES,
    DEFAULT_CALENDAR_MODULE,
    parse_enabled_modules,
    normalize_calendar_module,
)
from app.settings import settings
from typing import List
from io import BytesIO
import pandas as pd
from pandas.api.types import is_numeric_dtype
from openpyxl import Workbook
from fastapi.responses import StreamingResponse
from app.infrastructure.security.jwt import require_admin_user

router = APIRouter(prefix="/horas", tags=["horas"], dependencies=[Depends(get_current_user)])
SUBSISTENCIA_VALOR_POR_TURNO = float(settings.SUBSISTENCIA_VALOR_POR_TURNO)
METRICAS_MODULOS_EXCLUIDOS_GENERAL = {"supervisores"}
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


def _prioridad_turno_sobretiempo(turno: Turno | None) -> int:
    if not turno:
        return 0
    codigo_normalizado = (turno.codigo or "").strip().upper()
    if "N" in codigo_normalizado:
        return 2
    if "T" in codigo_normalizado:
        return 1
    return 0


def _get_subsistencia_invalida_map(rows_turnos: list[HorasMensuales]) -> dict[tuple[int, int], bool]:
    invalida_map: dict[tuple[int, int], bool] = {}
    for row in rows_turnos:
        if row.turno_id is None:
            continue
        key = (row.agente_id, row.dia)
        invalida_map[key] = bool(invalida_map.get(key, False) or bool(getattr(row, "subsistencia_invalida", False)))
    return invalida_map


def _prioridad_modulo_subsistencia(modulo: str | None) -> int:
    if modulo == DEFAULT_CALENDAR_MODULE:
        return 0
    if modulo == "supervisores":
        return 1
    if modulo == "bitacora":
        return 2
    if modulo == "reclamos_en_linea":
        return 3
    if modulo == "servicios_en_linea":
        return 4
    return 10


def _hours_to_hms(hours_value: float) -> str:
    total_seconds = int(round((hours_value or 0) * 3600))
    sign = "-" if total_seconds < 0 else ""
    total_seconds = abs(total_seconds)
    hh = total_seconds // 3600
    mm = (total_seconds % 3600) // 60
    ss = total_seconds % 60
    return f"{sign}{hh:02d}:{mm:02d}:{ss:02d}"


def _parse_horas_turno(turno: Turno | None) -> float:
    return parse_horas_turno(turno)


def _calcular_bloque_horas(turno: Turno | None) -> dict:
    return calcular_bloque_horas_por_turno(turno)


def _total_horas_bloque(bloque: dict) -> float:
    return float(
        bloque.get("horas_extras", 0)
        + bloque.get("horas_suplementarias", 0)
        + bloque.get("horas_100", 0)
        + bloque.get("horas_50", 0)
        + bloque.get("horas_nocturnas", 0)
        + bloque.get("horas_25", 0)
    )


def _total_horas_registro(hm: HorasMensuales | None) -> float:
    if not hm:
        return 0.0
    return float(
        (hm.horas_extras or 0)
        + (hm.horas_suplementarias or 0)
        + (hm.horas_100 or 0)
        + (hm.horas_50 or 0)
        + (hm.horas_nocturnas or 0)
        + (hm.horas_25 or 0)
    )


def _dedupe_horas_rows(rows: list[HorasMensuales]) -> list[HorasMensuales]:
    by_key: dict[tuple[int, int, int, int, str], HorasMensuales] = {}
    for row in rows:
        key = (
            int(row.agente_id),
            int(row.anio),
            int(row.mes),
            int(row.dia),
            str(row.modulo_calendario or ''),
        )
        current = by_key.get(key)
        if current is None or int(row.id or 0) > int(current.id or 0):
            by_key[key] = row
    return list(by_key.values())


def _datos_sobretiempo_automatico_desde_turno(turno: Turno | None) -> dict | None:
    if not turno:
        return None

    config = _get_sobretiempo_config_por_codigo(turno.codigo)
    if not config:
        return None

    horas_100 = float(config["horas_100"])
    horas_50 = float(config["horas_50"])
    horas_25 = float(config["horas_25"])
    return {
        "turno_id": None,
        "modulo_calendario": "sobretiempos",
        "horas_extras": horas_100,
        "horas_suplementarias": horas_50,
        "horas_100": horas_100,
        "horas_50": horas_50,
        "horas_nocturnas": horas_25,
        "horas_25": horas_25,
        "hora_inicio": turno.hora_inicio,
        "hora_fin": turno.hora_fin,
    }


def _resolver_turno_sobretiempo_automatico(
    db: Session,
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    turno_preferido: Turno | None = None,
) -> Turno | None:
    mejor_turno: Turno | None = None
    mejor_prioridad = 0

    if turno_preferido:
        prioridad_preferida = _prioridad_turno_sobretiempo(turno_preferido)
        if prioridad_preferida > 0:
            mejor_turno = turno_preferido
            mejor_prioridad = prioridad_preferida

    rows_fuente = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == agente_id,
        HorasMensuales.anio == anio,
        HorasMensuales.mes == mes,
        HorasMensuales.dia == dia,
        HorasMensuales.turno_id.isnot(None),
        HorasMensuales.modulo_calendario.notin_(("sobretiempos", "subsistencias")),
    ).all()

    turno_ids = {int(row.turno_id) for row in rows_fuente if row.turno_id}
    if not turno_ids:
        return mejor_turno

    turnos_por_id = {
        turno.id: turno
        for turno in db.query(Turno).filter(Turno.id.in_(tuple(turno_ids))).all()
    }

    for row in rows_fuente:
        turno = turnos_por_id.get(int(row.turno_id)) if row.turno_id else None
        prioridad = _prioridad_turno_sobretiempo(turno)
        if prioridad > mejor_prioridad:
            mejor_turno = turno
            mejor_prioridad = prioridad

    return mejor_turno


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

    db.flush()

    registro_sobretiempo = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == agente_id,
        HorasMensuales.anio == anio,
        HorasMensuales.mes == mes,
        HorasMensuales.dia == dia,
        HorasMensuales.modulo_calendario == "sobretiempos",
    ).first()

    turno_fuente = _resolver_turno_sobretiempo_automatico(
        db,
        agente_id,
        anio,
        mes,
        dia,
        turno_preferido=turno,
    )
    data_auto = _datos_sobretiempo_automatico_desde_turno(turno_fuente)
    if not data_auto:
        if registro_sobretiempo:
            db.delete(registro_sobretiempo)
        return

    payload = {
        "agente_id": agente_id,
        "anio": anio,
        "mes": mes,
        "dia": dia,
        "motivo_id": motivo_id,
        **data_auto,
    }

    if registro_sobretiempo:
        for key, value in payload.items():
            setattr(registro_sobretiempo, key, value)
        return

    db.add(HorasMensuales(**payload))


def _build_synthetic_sobretiempo_row(
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    motivo_id: int | None,
    es_cambio_turno: bool,
    turno: Turno | None,
) -> dict | None:
    data_auto = _datos_sobretiempo_automatico_desde_turno(turno)
    if not data_auto:
        return None

    return {
        "id": 0,
        "agente_id": agente_id,
        "anio": anio,
        "mes": mes,
        "dia": dia,
        "turno_id": None,
        "motivo_id": motivo_id,
        "modulo_calendario": "sobretiempos",
        "es_cambio_turno": bool(es_cambio_turno),
        "horas_100": float(data_auto.get("horas_100") or 0),
        "horas_50": float(data_auto.get("horas_50") or 0),
        "horas_25": float(data_auto.get("horas_25") or 0),
        "hora_inicio": data_auto.get("hora_inicio"),
        "hora_fin": data_auto.get("hora_fin"),
    }


def _parse_time(value: str) -> dt_time:
    parts = [int(p) for p in value.split(':') if p.strip() != '']
    if len(parts) < 2:
        raise ValueError('Hora inválida')
    hh = max(0, min(23, parts[0]))
    mm = max(0, min(59, parts[1]))
    ss = max(0, min(59, parts[2])) if len(parts) > 2 else 0
    return dt_time(hh, mm, ss)


def _minutes_since_midnight(t: dt_time) -> int:
    return t.hour * 60 + t.minute


def _interval_minutes(start_min: int, end_min: int) -> int:
    if end_min >= start_min:
        return end_min - start_min
    return (1440 - start_min) + end_min


def _overlap_minutes(a_start: int, a_end: int, b_start: int, b_end: int) -> int:
    def expand(s: int, e: int) -> list[tuple[int, int]]:
        if e >= s:
            return [(s, e)]
        return [(s, 1440), (0, e)]

    total = 0
    for sa, ea in expand(a_start, a_end):
        for sb, eb in expand(b_start, b_end):
            left = max(sa, sb)
            right = min(ea, eb)
            if right > left:
                total += right - left
    return total


def _assert_agent_calendar_enabled(db: Session, agente_id: int, modulo_calendario: str):
    agente = db.query(Agente).filter(Agente.id == agente_id).first()
    if not agente:
        raise HTTPException(status_code=404, detail="Agente no encontrado")
    modulo = normalize_calendar_module(modulo_calendario)
    habilitados = parse_enabled_modules(getattr(agente, "calendarios_habilitados", None))
    if modulo not in habilitados:
        raise HTTPException(status_code=403, detail=f"Operador no habilitado para el módulo '{modulo}'")
    return


def _get_regla_activa(
    db: Session,
    agente_id: int,
    modulo_calendario: str,
    fecha: date,
) -> AsignacionCalendario | None:
    reglas = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == agente_id,
            AsignacionCalendario.modulo_calendario == modulo_calendario,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.fecha_inicio <= fecha,
            AsignacionCalendario.fecha_fin >= fecha,
        )
        .order_by(AsignacionCalendario.fecha_inicio.desc())
        .all()
    )
    return reglas[0] if reglas else None


def _get_fecha_ancla_4_2(db: Session, regla: AsignacionCalendario) -> date:
    return regla.fecha_inicio


def _es_dia_laboral_por_clase(fecha: date, clase_turno: str, fecha_ancla: date) -> bool:
    if clase_turno == "5-2":
        return 0 <= fecha.weekday() <= 4

    if clase_turno != "4-2":
        return True

    diff_days = (fecha - fecha_ancla).days
    if diff_days < 0:
        return False
    ciclo = diff_days % 6
    return ciclo < 4


def _assert_shift_class_assignment_rule(
    db: Session,
    agente_id: int,
    modulo_calendario: str,
    anio: int,
    mes: int,
    dia: int,
    turno_id: int | None,
):
    if turno_id is None or turno_id == 0:
        return

    if modulo_calendario != DEFAULT_CALENDAR_MODULE:
        return

    fecha = date(anio, mes, dia)
    regla = _get_regla_activa(db, agente_id, modulo_calendario, fecha)
    if not regla:
        return

    turno = db.query(Turno).filter(Turno.id == turno_id).first()
    if not turno:
        raise HTTPException(status_code=404, detail="Turno no encontrado")

    if turno.modulo_calendario != modulo_calendario:
        raise HTTPException(status_code=400, detail="Turno no pertenece al calendario seleccionado")


@router.get("/excel/plantilla")
def exportar_plantasilla_horas_excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "HorasMensuales"
    ws.append([
        "agente_id",
        "anio",
        "mes",
        "dia",
        "modulo_calendario",
        "turno_codigo",
        "horas_extras",
        "horas_suplementarias",
        "horas_100",
        "horas_50",
        "horas_nocturnas",
        "horas_25",
        "motivo_id",
    ])
    ws.append([1, 2024, 1, 1, "turnos", "M", 0, 0, 0, 0, 0, 0, ""])
    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    headers = {"Content-Disposition": 'attachment; filename="plantilla_horas_mensuales.xlsx"'}
    return StreamingResponse(buffer, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers=headers)


@router.post("/excel/importar", dependencies=[Depends(require_admin_user)])
def importar_horas_mensuales_excel(file: UploadFile = File(...), db: Session = Depends(get_db)):
    filename = (file.filename or "").lower()
    if not filename.endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Archivo no soportado")

    raw_content = file.file.read()
    if not raw_content:
        raise HTTPException(status_code=400, detail="El archivo está vacío")
    if len(raw_content) > settings.IMPORT_MAX_BYTES:
        raise HTTPException(status_code=413, detail=f"Archivo demasiado grande. Máximo permitido: {settings.IMPORT_MAX_BYTES} bytes")

    try:
        df = pd.read_excel(BytesIO(raw_content))
    except Exception:
        raise HTTPException(status_code=400, detail="No se pudo leer el Excel. Verifique formato y contenido")

    required_cols = {"agente_id", "anio", "mes", "dia"}
    if not required_cols.issubset(df.columns):
        raise HTTPException(status_code=400, detail=f"Faltan columnas requeridas: {required_cols - set(df.columns)}")
    if df.empty:
        raise HTTPException(status_code=400, detail="El archivo no contiene filas para importar")

    numeric_cols = ["agente_id", "anio", "mes", "dia", "horas_extras", "horas_suplementarias", "horas_100", "horas_50", "horas_nocturnas", "horas_25", "motivo_id"]
    for col in numeric_cols:
        if col in df.columns and not is_numeric_dtype(df[col]):
            converted = pd.to_numeric(df[col], errors="coerce")
            if converted.isna().any():
                raise HTTPException(status_code=400, detail=f"Columna {col} contiene valores no numéricos")
            df[col] = converted

    creados = 0
    actualizados = 0

    try:
        for _, row in df.iterrows():
            agente_id = int(row["agente_id"])
            anio = int(row["anio"])
            mes = int(row["mes"])
            dia = int(row["dia"])
            modulo = str(row.get("modulo_calendario") or DEFAULT_CALENDAR_MODULE)
            turno_codigo = str(row.get("turno_codigo") or "").strip()

            turno_id = None
            if turno_codigo:
                turno_obj = db.query(Turno).filter(func.upper(func.trim(Turno.codigo)) == turno_codigo.upper(), func.coalesce(func.trim(Turno.modulo_calendario), DEFAULT_CALENDAR_MODULE) == modulo).first()
                if turno_obj:
                    turno_id = turno_obj.id

            valores = {
                "agente_id": agente_id,
                "anio": anio,
                "mes": mes,
                "dia": dia,
                "modulo_calendario": modulo,
                "turno_id": int(turno_id) if turno_id else None,
                "horas_extras": float(row.get("horas_extras") or 0),
                "horas_suplementarias": float(row.get("horas_suplementarias") or 0),
                "horas_100": float(row.get("horas_100") or 0),
                "horas_50": float(row.get("horas_50") or 0),
                "horas_nocturnas": float(row.get("horas_nocturnas") or 0),
                "horas_25": float(row.get("horas_25") or 0),
                "motivo_id": int(row.get("motivo_id")) if row.get("motivo_id") and not pd.isna(row.get("motivo_id")) else None,
            }

            existing = (
                db.query(HorasMensuales)
                .filter(
                    HorasMensuales.agente_id == agente_id,
                    HorasMensuales.anio == anio,
                    HorasMensuales.mes == mes,
                    HorasMensuales.dia == dia,
                    HorasMensuales.modulo_calendario == modulo,
                )
                .first()
            )

            if existing:
                for k, v in valores.items():
                    setattr(existing, k, v)
                actualizados += 1
            else:
                db.add(HorasMensuales(**valores))
                creados += 1
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Archivo con estructura inválida o datos inconsistentes")

    db.commit()
    return {"detail": "Importación completada", "creados": creados, "actualizados": actualizados}
    # Regla flexible: ya no bloquea por 4-2 / 5-2; la advertencia se maneja en frontend.
    return


def _assert_not_locked_to_other_calendar(
    db: Session,
    agente_id: int,
    modulo_calendario: str,
    anio: int,
    mes: int,
    dia: int,
) -> str | None:
    fecha = date(anio, mes, dia)
    warning: str | None = None
    registro_otro_modulo = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.agente_id == agente_id,
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.dia == dia,
            HorasMensuales.turno_id.isnot(None),
            HorasMensuales.modulo_calendario.notin_(tuple(BASE_CALENDAR_MODULES)),
            HorasMensuales.modulo_calendario != modulo_calendario,
        )
        .order_by(HorasMensuales.id.desc())
        .first()
    )

    if registro_otro_modulo:
        warning = (
            f"Operador ya tiene turno en {registro_otro_modulo.modulo_calendario}. "
            f"Se permite agregar también {modulo_calendario} para la fecha seleccionada."
        )

    regla_activa_otro = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.agente_id == agente_id,
            AsignacionCalendario.activo == True,
            AsignacionCalendario.modulo_calendario.notin_(tuple(BASE_CALENDAR_MODULES)),
            AsignacionCalendario.fecha_inicio <= fecha,
            AsignacionCalendario.fecha_fin >= fecha,
        )
        .order_by(AsignacionCalendario.fecha_inicio.desc())
        .first()
    )
    if (not regla_activa_otro) or (regla_activa_otro.modulo_calendario == modulo_calendario):
        return warning

    if warning is None:
        warning = (
            f"Operador pertenece al módulo {regla_activa_otro.modulo_calendario}. "
            f"Se permite agregar también {modulo_calendario} para la fecha seleccionada."
        )
    return warning


@router.post("/bulk-asignar", summary="Asignar turnos en lote (bulk)")
def bulk_asignar_turnos(payload: list[dict] = Body(...), db: Session = Depends(get_db)):
    results = []
    FRAGMENT_SIZE = 50
    total = len(payload)
    for i in range(0, total, FRAGMENT_SIZE):
        fragment = payload[i:i+FRAGMENT_SIZE]
        for item in fragment:
            try:
                with db.begin_nested():
                    agente_id = item.get('agente_id')
                    anio = item.get('anio')
                    mes = item.get('mes')
                    dia = item.get('dia')
                    turno_id = item.get('turno_id')
                    modulo_calendario = normalize_calendar_module(item.get('modulo_calendario'))
                    warning: str | None = None

                    if turno_id is not None and turno_id != 0:
                        _assert_agent_calendar_enabled(db, agente_id, modulo_calendario)
                        warning = _assert_not_locked_to_other_calendar(
                            db,
                            agente_id,
                            modulo_calendario,
                            anio,
                            mes,
                            dia,
                        )
                        _assert_shift_class_assignment_rule(
                            db,
                            agente_id,
                            modulo_calendario,
                            anio,
                            mes,
                            dia,
                            turno_id,
                        )

                    existentes = db.query(HorasMensuales).filter(
                        HorasMensuales.agente_id == agente_id,
                        HorasMensuales.anio == anio,
                        HorasMensuales.mes == mes,
                        HorasMensuales.dia == dia,
                        HorasMensuales.modulo_calendario == modulo_calendario,
                    ).order_by(HorasMensuales.id.desc()).all()
                    existing = existentes[0] if existentes else None

                    total_anterior = sum(_total_horas_registro(row) for row in existentes)
                    if len(existentes) > 1 and not (turno_id is None or turno_id == 0):
                        for row in existentes[1:]:
                            db.delete(row)
                        db.flush()

                    if turno_id is None or turno_id == 0:
                        if existentes:
                            for row in existentes:
                                db.delete(row)
                            db.flush()
                        _sincronizar_sobretiempo_automatico_desde_turno(
                            db,
                            agente_id,
                            anio,
                            mes,
                            dia,
                            modulo_calendario,
                            turno=None,
                            motivo_id=item.get("motivo_id"),
                        )
                        if existentes:
                            out = {
                                'deleted': True,
                                'delta_horas_promedio': round(-total_anterior, 2),
                                'delta_horas_promedio_hms': _hours_to_hms(round(-total_anterior, 2)),
                                **item
                            }
                            if warning:
                                out["warning"] = warning
                            results.append(out)
                        else:
                            out = {'deleted': False, 'delta_horas_promedio': 0.0, 'delta_horas_promedio_hms': _hours_to_hms(0.0), **item}
                            if warning:
                                out["warning"] = warning
                            results.append(out)
                        continue

                    turno = db.query(Turno).filter(Turno.id == turno_id).first()
                    if not turno:
                        raise HTTPException(status_code=404, detail='Turno no encontrado')
                    if turno.modulo_calendario != modulo_calendario:
                        raise HTTPException(status_code=400, detail='Turno no pertenece al calendario seleccionado')

                    horas_data = dict(item)
                    horas_data['modulo_calendario'] = modulo_calendario
                    bloque_nuevo = _calcular_bloque_horas(turno)
                    horas_data.update(bloque_nuevo)
                    total_nuevo = _total_horas_bloque(bloque_nuevo)
                    delta = round(total_nuevo - total_anterior, 2)

                    if existing:
                        for key, value in horas_data.items():
                            setattr(existing, key, value)
                        out = {'updated': True, 'delta_horas_promedio': delta, 'delta_horas_promedio_hms': _hours_to_hms(delta), **item}
                        if warning:
                            out["warning"] = warning
                        results.append(out)
                    else:
                        hm = HorasMensuales(**horas_data)
                        db.add(hm)
                        out = {'created': True, 'delta_horas_promedio': delta, 'delta_horas_promedio_hms': _hours_to_hms(delta), **item}
                        if warning:
                            out["warning"] = warning
                        results.append(out)

                    _sincronizar_sobretiempo_automatico_desde_turno(
                        db,
                        agente_id,
                        anio,
                        mes,
                        dia,
                        modulo_calendario,
                        turno=turno,
                        motivo_id=item.get("motivo_id"),
                    )
                    db.flush()
            except HTTPException as e:
                results.append({"error": str(e.detail), **item})
            except Exception as e:
                results.append({"error": str(e), **item})
        db.commit()
    return results

@router.post("/eliminar-dia-todos")
def eliminar_dia_todos_calendarios(payload: dict = Body(...), db: Session = Depends(get_db)):
    try:
        agente_id = int(payload.get("agente_id"))
        anio = int(payload.get("anio"))
        mes = int(payload.get("mes"))
        dia = int(payload.get("dia"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Parámetros inválidos para eliminar día")

    eliminados = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.agente_id == agente_id,
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.dia == dia,
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"ok": True, "eliminados": eliminados}


@router.post("/subsistencias/invalida")
def marcar_subsistencia_invalida(payload: SubsistenciaInvalidaToggle, db: Session = Depends(get_db)):
    modulo_preferido = (
        normalize_calendar_module(payload.modulo_calendario)
        if payload.modulo_calendario
        else None
    )

    registros_turno = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == payload.agente_id,
        HorasMensuales.anio == payload.anio,
        HorasMensuales.mes == payload.mes,
        HorasMensuales.dia == payload.dia,
        HorasMensuales.turno_id.isnot(None),
        HorasMensuales.modulo_calendario.notin_(("vacaciones", "sobretiempos", "subsistencias")),
    ).all()

    if not registros_turno:
        raise HTTPException(status_code=400, detail="No existe turno asignado para marcar subsistencia inválida")

    registro_turno = None
    if modulo_preferido and modulo_preferido not in ("vacaciones", "sobretiempos", "subsistencias"):
        registro_turno = next(
            (row for row in registros_turno if row.modulo_calendario == modulo_preferido),
            None,
        )
    if not registro_turno:
        registro_turno = next(
            (row for row in registros_turno if row.modulo_calendario == DEFAULT_CALENDAR_MODULE),
            None,
        )
    if not registro_turno:
        registro_turno = registros_turno[0]

    invalida = bool(payload.invalida)
    hora_inicio_real = None
    hora_fin_real = None
    if invalida:
        if payload.hora_inicio_real:
            try:
                hora_inicio_real = _parse_time(payload.hora_inicio_real)
            except ValueError:
                raise HTTPException(status_code=400, detail="Hora de inicio real inválida")
        if payload.hora_fin_real:
            try:
                hora_fin_real = _parse_time(payload.hora_fin_real)
            except ValueError:
                raise HTTPException(status_code=400, detail="Hora de salida real inválida")

    for row in registros_turno:
        row.subsistencia_invalida = invalida if row.id == registro_turno.id else False
        if row.id == registro_turno.id:
            if invalida:
                if hora_inicio_real is not None:
                    row.hora_inicio = hora_inicio_real
                if hora_fin_real is not None:
                    row.hora_fin = hora_fin_real
            else:
                row.hora_inicio = None
                row.hora_fin = None

    db.commit()
    db.refresh(registro_turno)
    return {
        "ok": True,
        "agente_id": registro_turno.agente_id,
        "anio": registro_turno.anio,
        "mes": registro_turno.mes,
        "dia": registro_turno.dia,
        "modulo_calendario": registro_turno.modulo_calendario,
        "subsistencia_invalida": bool(registro_turno.subsistencia_invalida),
        "hora_inicio": registro_turno.hora_inicio,
        "hora_fin": registro_turno.hora_fin,
    }

@router.get("/mensuales")
def obtener_horas_mensuales(
    anio: int = Query(...),
    mes: int = Query(...),
    modulo_calendario: str = Query(DEFAULT_CALENDAR_MODULE),
    db: Session = Depends(get_db),
):
    """
    Devuelve todas las horas mensuales para un año y mes dados.
    """
    modulo = normalize_calendar_module(modulo_calendario)
    if modulo == "sobretiempos":
        rows_sobretiempos = db.query(HorasMensuales).filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.modulo_calendario == "sobretiempos",
        ).order_by(HorasMensuales.id.desc()).all()
        rows_sobretiempos = _dedupe_horas_rows(rows_sobretiempos)

        existing_keys = {(row.agente_id, row.dia) for row in rows_sobretiempos}
        rows_fuente = db.query(HorasMensuales).filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.turno_id.isnot(None),
            HorasMensuales.modulo_calendario.notin_(("sobretiempos", "subsistencias")),
        ).order_by(HorasMensuales.id.desc()).all()
        rows_fuente = _dedupe_horas_rows(rows_fuente)

        turno_ids = {int(row.turno_id) for row in rows_fuente if row.turno_id}
        turnos_map = {
            turno.id: turno
            for turno in (
                db.query(Turno).filter(Turno.id.in_(tuple(turno_ids))).all()
                if turno_ids
                else []
            )
        }

        mejores_por_dia: dict[tuple[int, int], tuple[int, HorasMensuales, Turno]] = {}
        for row in rows_fuente:
            turno = turnos_map.get(int(row.turno_id)) if row.turno_id else None
            prioridad = _prioridad_turno_sobretiempo(turno)
            if prioridad <= 0 or not turno:
                continue
            key = (row.agente_id, row.dia)
            actual = mejores_por_dia.get(key)
            if not actual or prioridad > actual[0]:
                mejores_por_dia[key] = (prioridad, row, turno)

        synthetic_rows: list[dict] = []
        for key, (_prioridad, row, turno) in mejores_por_dia.items():
            if key in existing_keys:
                continue
            synthetic = _build_synthetic_sobretiempo_row(
                agente_id=row.agente_id,
                anio=row.anio,
                mes=row.mes,
                dia=row.dia,
                motivo_id=row.motivo_id,
                es_cambio_turno=bool(row.es_cambio_turno),
                turno=turno,
            )
            if synthetic:
                synthetic_rows.append(synthetic)

        return [*rows_sobretiempos, *synthetic_rows]

    if modulo == "subsistencias":
        rows_turnos = db.query(HorasMensuales).filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.turno_id.isnot(None),
            HorasMensuales.modulo_calendario.notin_(("vacaciones", "sobretiempos", "subsistencias")),
        ).all()
        rows_sobretiempos = db.query(HorasMensuales).filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.modulo_calendario == "sobretiempos",
        ).all()

        map_turnos: dict[tuple[int, int], dict] = {}
        referencia_por_dia: dict[tuple[int, int], tuple[int, HorasMensuales]] = {}
        invalida_por_dia: dict[tuple[int, int], HorasMensuales] = {}
        invalida_map = _get_subsistencia_invalida_map(rows_turnos)
        for row in rows_turnos:
            if row.turno_id is None:
                continue
            key = (row.agente_id, row.dia)
            prioridad = _prioridad_modulo_subsistencia(row.modulo_calendario)
            actual = referencia_por_dia.get(key)
            if not actual or prioridad < actual[0]:
                referencia_por_dia[key] = (prioridad, row)
            if bool(getattr(row, "subsistencia_invalida", False)):
                invalida_por_dia[key] = row

        for key, (_prioridad, row_ref) in referencia_por_dia.items():
            row_fuente = invalida_por_dia.get(key) if bool(invalida_map.get(key, False)) else None
            row_base = row_fuente or row_ref
            subsistencia_invalida = bool(invalida_map.get(key, False))
            map_turnos[key] = {
                "id": 0,
                "agente_id": row_ref.agente_id,
                "anio": anio,
                "mes": mes,
                "dia": row_ref.dia,
                "turno_id": row_base.turno_id,
                "motivo_id": row_base.motivo_id,
                "modulo_calendario": "subsistencias",
                "modulo_referencia": row_base.modulo_calendario,
                "es_cambio_turno": bool(row_base.es_cambio_turno),
                "horas_100": 0.0,
                "horas_50": 0.0,
                "horas_25": 0.0,
                "es_sobretiempo": False,
                "subsistencia_invalida": subsistencia_invalida,
                "subsistencia_valor": 0.0 if subsistencia_invalida else SUBSISTENCIA_VALOR_POR_TURNO,
                "subsistencia_turno_cumplido": 0 if subsistencia_invalida else 1,
                "hora_inicio": row_base.hora_inicio,
                "hora_fin": row_base.hora_fin,
            }

        for row in rows_sobretiempos:
            key = (row.agente_id, row.dia)
            existente = map_turnos.get(key)
            if existente:
                existente["es_sobretiempo"] = True
                continue
            map_turnos[key] = {
                "id": 0,
                "agente_id": row.agente_id,
                "anio": anio,
                "mes": mes,
                "dia": row.dia,
                "turno_id": None,
                "motivo_id": row.motivo_id,
                "modulo_calendario": "subsistencias",
                "modulo_referencia": None,
                "es_cambio_turno": bool(row.es_cambio_turno),
                "horas_100": float(row.horas_100 or 0),
                "horas_50": float(row.horas_50 or 0),
                "horas_25": float(row.horas_25 or 0),
                "es_sobretiempo": True,
                "subsistencia_invalida": bool(invalida_map.get(key, False)),
                "subsistencia_valor": 0.0 if invalida_map.get(key, False) else SUBSISTENCIA_VALOR_POR_TURNO,
                "subsistencia_turno_cumplido": 0 if invalida_map.get(key, False) else 1,
                "hora_inicio": None,
                "hora_fin": None,
            }
        return list(map_turnos.values())

    horas = db.query(HorasMensuales).filter(
        HorasMensuales.anio == anio,
        HorasMensuales.mes == mes,
        HorasMensuales.modulo_calendario == modulo,
    ).order_by(HorasMensuales.id.desc()).all()
    horas = _dedupe_horas_rows(horas)
    return horas


@router.get("/mensuales-consolidado")
def obtener_horas_mensuales_consolidado(
    anio: int = Query(...),
    mes: int = Query(...),
    db: Session = Depends(get_db),
):
    inicio_mes = date(anio, mes, 1)
    inicio_siguiente_mes = date(anio + 1, 1, 1) if mes == 12 else date(anio, mes + 1, 1)
    fin_mes = inicio_siguiente_mes - timedelta(days=1)

    horas_rows = (
        db.query(HorasMensuales)
        .filter(
            HorasMensuales.anio == anio,
            HorasMensuales.mes == mes,
            HorasMensuales.modulo_calendario.in_(tuple(m for m in CALENDAR_MODULES if m != "subsistencias")),
            HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)),
        )
        .order_by(HorasMensuales.id.desc())
        .all()
    )
    horas_rows = _dedupe_horas_rows(horas_rows)

    reglas_rows = (
        db.query(AsignacionCalendario)
        .filter(
            AsignacionCalendario.activo == True,
            AsignacionCalendario.modulo_calendario.in_(tuple(m for m in CALENDAR_MODULES if m != "subsistencias")),
            AsignacionCalendario.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)),
            AsignacionCalendario.fecha_inicio <= fin_mes,
            AsignacionCalendario.fecha_fin >= inicio_mes,
        )
        .all()
    )

    horas_por_modulo: dict[str, list[dict]] = {modulo: [] for modulo in CALENDAR_MODULES}
    for row in horas_rows:
        modulo = row.modulo_calendario
        if modulo not in horas_por_modulo:
            continue
        horas_por_modulo[modulo].append({
            "id": row.id,
            "agente_id": row.agente_id,
            "anio": row.anio,
            "mes": row.mes,
            "dia": row.dia,
            "turno_id": row.turno_id,
            "motivo_id": row.motivo_id,
            "modulo_calendario": row.modulo_calendario,
            "es_cambio_turno": bool(row.es_cambio_turno),
            "subsistencia_invalida": bool(getattr(row, "subsistencia_invalida", False)),
            "hora_inicio": row.hora_inicio,
            "hora_fin": row.hora_fin,
            "horas_100": float(row.horas_100 or 0),
            "horas_50": float(row.horas_50 or 0),
            "horas_25": float(row.horas_25 or 0),
        })

    sobre_rows = horas_por_modulo.get("sobretiempos", [])
    sobre_keys = {(row["agente_id"], row["dia"]) for row in sobre_rows}
    rows_fuente_consolidado: list[dict] = []
    for modulo_fuente, rows_modulo in horas_por_modulo.items():
        if modulo_fuente in ("sobretiempos", "subsistencias"):
            continue
        for row in rows_modulo:
            if row.get("turno_id"):
                rows_fuente_consolidado.append(row)

    turno_ids_consolidado = {int(row["turno_id"]) for row in rows_fuente_consolidado if row.get("turno_id")}
    turnos_map_consolidado = {
        turno.id: turno
        for turno in (
            db.query(Turno).filter(Turno.id.in_(tuple(turno_ids_consolidado))).all()
            if turno_ids_consolidado
            else []
        )
    }

    mejores_por_dia_consolidado: dict[tuple[int, int], tuple[int, dict, Turno]] = {}
    for row in rows_fuente_consolidado:
        turno_id = row.get("turno_id")
        turno = turnos_map_consolidado.get(int(turno_id)) if turno_id else None
        prioridad = _prioridad_turno_sobretiempo(turno)
        if prioridad <= 0 or not turno:
            continue
        key = (row["agente_id"], row["dia"])
        actual = mejores_por_dia_consolidado.get(key)
        if not actual or prioridad > actual[0]:
            mejores_por_dia_consolidado[key] = (prioridad, row, turno)

    for key, (_prioridad, row, turno) in mejores_por_dia_consolidado.items():
        if key in sobre_keys:
            continue
        synthetic = _build_synthetic_sobretiempo_row(
            agente_id=row["agente_id"],
            anio=anio,
            mes=mes,
            dia=row["dia"],
            motivo_id=row.get("motivo_id"),
            es_cambio_turno=bool(row.get("es_cambio_turno")),
            turno=turno,
        )
        if synthetic:
            sobre_rows.append(synthetic)
            sobre_keys.add(key)
    horas_por_modulo["sobretiempos"] = sobre_rows

    subs_map: dict[tuple[int, int], dict] = {}
    invalida_map: dict[tuple[int, int], bool] = {}
    referencia_por_dia: dict[tuple[int, int], tuple[int, dict]] = {}
    invalida_por_dia: dict[tuple[int, int], dict] = {}

    rows_turnos_subs: list[dict] = []
    for modulo_fuente, rows_modulo in horas_por_modulo.items():
        if modulo_fuente in ("vacaciones", "sobretiempos", "subsistencias"):
            continue
        for row in rows_modulo:
            if row.get("turno_id") is None:
                continue
            rows_turnos_subs.append(row)

    for row in rows_turnos_subs:
        key = (row["agente_id"], row["dia"])
        invalida_actual = bool(row.get("subsistencia_invalida", False))
        invalida_map[key] = bool(invalida_map.get(key, False) or invalida_actual)

        prioridad = _prioridad_modulo_subsistencia(str(row.get("modulo_calendario") or ""))
        actual = referencia_por_dia.get(key)
        if not actual or prioridad < actual[0]:
            referencia_por_dia[key] = (prioridad, row)

        if invalida_actual:
            invalida_por_dia[key] = row

    for key, (_prioridad, row_ref) in referencia_por_dia.items():
        row_fuente = invalida_por_dia.get(key) if bool(invalida_map.get(key, False)) else None
        row_base = row_fuente or row_ref
        subsistencia_invalida = bool(invalida_map.get(key, False))
        subs_map[key] = {
            "id": 0,
            "agente_id": row_ref["agente_id"],
            "anio": anio,
            "mes": mes,
            "dia": row_ref["dia"],
            "turno_id": row_base.get("turno_id"),
            "motivo_id": row_base.get("motivo_id"),
            "modulo_calendario": "subsistencias",
            "modulo_referencia": row_base.get("modulo_calendario"),
            "es_cambio_turno": bool(row_base.get("es_cambio_turno")),
            "horas_100": 0.0,
            "horas_50": 0.0,
            "horas_25": 0.0,
            "es_sobretiempo": False,
            "subsistencia_invalida": subsistencia_invalida,
            "subsistencia_valor": 0.0 if subsistencia_invalida else SUBSISTENCIA_VALOR_POR_TURNO,
            "subsistencia_turno_cumplido": 0 if subsistencia_invalida else 1,
            "hora_inicio": row_base.get("hora_inicio"),
            "hora_fin": row_base.get("hora_fin"),
        }
    for row in horas_por_modulo.get("sobretiempos", []):
        key = (row["agente_id"], row["dia"])
        existente = subs_map.get(key)
        if existente:
            existente["es_sobretiempo"] = True
            continue
        subs_map[key] = {
            "id": 0,
            "agente_id": row["agente_id"],
            "anio": anio,
            "mes": mes,
            "dia": row["dia"],
            "turno_id": None,
            "motivo_id": row.get("motivo_id"),
            "modulo_calendario": "subsistencias",
            "modulo_referencia": None,
            "es_cambio_turno": bool(row.get("es_cambio_turno")),
            "horas_100": float(row.get("horas_100") or 0),
            "horas_50": float(row.get("horas_50") or 0),
            "horas_25": float(row.get("horas_25") or 0),
            "es_sobretiempo": True,
            "subsistencia_invalida": bool(invalida_map.get(key, False)),
            "subsistencia_valor": 0.0 if invalida_map.get(key, False) else SUBSISTENCIA_VALOR_POR_TURNO,
            "subsistencia_turno_cumplido": 0 if invalida_map.get(key, False) else 1,
            "hora_inicio": None,
            "hora_fin": None,
        }
    horas_por_modulo["subsistencias"] = list(subs_map.values())

    reglas_activas = [{
        "id": regla.id,
        "agente_id": regla.agente_id,
        "modulo_calendario": regla.modulo_calendario,
        "clase_turno": regla.clase_turno,
        "codigo_identificacion": regla.codigo_identificacion,
        "color_identificacion": regla.color_identificacion,
        "fecha_inicio": regla.fecha_inicio,
        "fecha_fin": regla.fecha_fin,
        "activo": regla.activo,
    } for regla in reglas_rows]

    return {
        "anio": anio,
        "mes": mes,
        "horas_por_modulo": horas_por_modulo,
        "reglas_activas": reglas_activas,
    }


@router.get("/resumen")
def obtener_resumen_horas(anio: int = Query(...), mes: int = Query(...), db: Session = Depends(get_db)):
    from sqlalchemy import func
    resumen = db.query(
        func.sum(HorasMensuales.horas_extras).label('total_horas_extras'),
        func.sum(HorasMensuales.horas_suplementarias).label('total_horas_suplementarias'),
        func.sum(HorasMensuales.horas_100).label('total_horas_100'),
        func.sum(HorasMensuales.horas_50).label('total_horas_50'),
        func.sum(HorasMensuales.horas_nocturnas).label('total_horas_nocturnas'),
        func.sum(HorasMensuales.horas_25).label('total_horas_25')
    ).filter(
        HorasMensuales.anio == anio,
        HorasMensuales.mes == mes,
        HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)),
    ).first()
    return {
        'total_horas_extras': float(resumen.total_horas_extras or 0),
        'total_horas_extras_hms': _hours_to_hms(float(resumen.total_horas_extras or 0)),
        'total_horas_suplementarias': float(resumen.total_horas_suplementarias or 0),
        'total_horas_suplementarias_hms': _hours_to_hms(float(resumen.total_horas_suplementarias or 0)),
        'total_horas_100': float(resumen.total_horas_100 or 0),
        'total_horas_100_hms': _hours_to_hms(float(resumen.total_horas_100 or 0)),
        'total_horas_50': float(resumen.total_horas_50 or 0),
        'total_horas_50_hms': _hours_to_hms(float(resumen.total_horas_50 or 0)),
        'total_horas_nocturnas': float(resumen.total_horas_nocturnas or 0),
        'total_horas_nocturnas_hms': _hours_to_hms(float(resumen.total_horas_nocturnas or 0)),
        'total_horas_25': float(resumen.total_horas_25 or 0),
        'total_horas_25_hms': _hours_to_hms(float(resumen.total_horas_25 or 0))
    }

@router.post(
    "/asignar",
    summary="Asignar turno a un agente",
    description="Asigna o actualiza el turno de un agente para un día específico. Si ya existe, actualiza; si no, crea."
)
def asignar_turno(payload: HorasMensualesCreate, db: Session = Depends(get_db)):
    import logging
    logger = logging.getLogger("uvicorn.error")
    warning: str | None = None

    try:
        logger.info(f"Payload recibido: {payload}")
        modulo_calendario = normalize_calendar_module(payload.modulo_calendario)

        if payload.turno_id is not None and payload.turno_id != 0:
            _assert_agent_calendar_enabled(db, payload.agente_id, modulo_calendario)
            warning = _assert_not_locked_to_other_calendar(
                db,
                payload.agente_id,
                modulo_calendario,
                payload.anio,
                payload.mes,
                payload.dia,
            )
            _assert_shift_class_assignment_rule(
                db,
                payload.agente_id,
                modulo_calendario,
                payload.anio,
                payload.mes,
                payload.dia,
                payload.turno_id,
            )

        if payload.turno_id is None or payload.turno_id == 0:
            existing_horas = db.query(HorasMensuales).filter(
                HorasMensuales.agente_id == payload.agente_id,
                HorasMensuales.anio == payload.anio,
                HorasMensuales.mes == payload.mes,
                HorasMensuales.dia == payload.dia,
                HorasMensuales.modulo_calendario == modulo_calendario,
            ).order_by(HorasMensuales.id.desc()).all()
            _sincronizar_sobretiempo_automatico_desde_turno(
                db,
                payload.agente_id,
                payload.anio,
                payload.mes,
                payload.dia,
                modulo_calendario,
                turno=None,
                motivo_id=payload.motivo_id,
            )
            if existing_horas:
                total_anterior = sum(_total_horas_registro(row) for row in existing_horas)
                for row in existing_horas:
                    db.delete(row)
                db.commit()
                logger.info("Registro eliminado por turno_id nulo o 0")
                return {
                    "accion": "deleted",
                    "delta_horas_promedio": round(-total_anterior, 2),
                    "delta_horas_promedio_hms": _hours_to_hms(round(-total_anterior, 2)),
                    "warning": warning if payload.turno_id is not None and payload.turno_id != 0 else None,
                }

            logger.info("No existe registro para eliminar")
            return {
                "accion": "no-op",
                "delta_horas_promedio": 0.0,
                "delta_horas_promedio_hms": _hours_to_hms(0.0),
                "warning": warning if payload.turno_id is not None and payload.turno_id != 0 else None,
            }

        turno = db.query(Turno).filter(Turno.id == payload.turno_id).first()
        if not turno:
            raise HTTPException(status_code=404, detail="Turno no encontrado")
        if turno.modulo_calendario != modulo_calendario:
            raise HTTPException(status_code=400, detail="Turno no pertenece al calendario seleccionado")

        horas_data = payload.model_dump()
        horas_data["modulo_calendario"] = modulo_calendario
        bloque_nuevo = _calcular_bloque_horas(turno)
        horas_data.update(bloque_nuevo)

        existing_horas_rows = db.query(HorasMensuales).filter(
            HorasMensuales.agente_id == payload.agente_id,
            HorasMensuales.anio == payload.anio,
            HorasMensuales.mes == payload.mes,
            HorasMensuales.dia == payload.dia,
            HorasMensuales.modulo_calendario == modulo_calendario,
        ).order_by(HorasMensuales.id.desc()).all()

        existing_horas = existing_horas_rows[0] if existing_horas_rows else None
        if len(existing_horas_rows) > 1:
            for row in existing_horas_rows[1:]:
                db.delete(row)
            db.flush()

        total_anterior = sum(_total_horas_registro(row) for row in existing_horas_rows)
        total_nuevo = _total_horas_bloque(bloque_nuevo)
        delta = round(total_nuevo - total_anterior, 2)

        if existing_horas:
            for key, value in horas_data.items():
                setattr(existing_horas, key, value)
            _sincronizar_sobretiempo_automatico_desde_turno(
                db,
                payload.agente_id,
                payload.anio,
                payload.mes,
                payload.dia,
                modulo_calendario,
                turno=turno,
                motivo_id=payload.motivo_id,
            )
            db.commit()
            db.refresh(existing_horas)
            logger.info("Registro actualizado")
            return {
                "accion": "updated",
                "delta_horas_promedio": delta,
                "delta_horas_promedio_hms": _hours_to_hms(delta),
                "registro": existing_horas,
                "warning": warning,
            }

        hm = HorasMensuales(**horas_data)
        db.add(hm)
        _sincronizar_sobretiempo_automatico_desde_turno(
            db,
            payload.agente_id,
            payload.anio,
            payload.mes,
            payload.dia,
            modulo_calendario,
            turno=turno,
            motivo_id=payload.motivo_id,
        )
        db.commit()
        db.refresh(hm)
        logger.info("Registro creado")
        return {
            "accion": "created",
            "delta_horas_promedio": delta,
            "delta_horas_promedio_hms": _hours_to_hms(delta),
            "registro": hm,
            "warning": warning,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Error al asignar turno: {e}")
        raise HTTPException(status_code=500, detail="Error al asignar turno")


@router.post(
    "/sobretiempos/asignar",
    summary="Asignar sobretiempos a un agente",
    description="Registra horas extra/suplementarias/nocturnas por rango horario."
)
def asignar_sobretiempos(payload: SobretiempoCreate, db: Session = Depends(get_db)):
    try:
        hora_inicio = _parse_time(payload.hora_inicio)
        hora_fin = _parse_time(payload.hora_fin)
    except ValueError:
        raise HTTPException(status_code=400, detail="Formato de hora inválido (use HH:MM)")

    start_min = _minutes_since_midnight(hora_inicio)
    end_min = _minutes_since_midnight(hora_fin)
    total_min = _interval_minutes(start_min, end_min)
    if total_min <= 0:
        raise HTTPException(status_code=400, detail="Rango horario inválido")

    modulo_calendario = normalize_calendar_module("sobretiempos")
    _assert_agent_calendar_enabled(db, payload.agente_id, modulo_calendario)
    _assert_not_locked_to_other_calendar(
        db,
        payload.agente_id,
        modulo_calendario,
        payload.anio,
        payload.mes,
        payload.dia,
    )

    # Ventana nocturna: 19:00 - 06:00
    night_min = _overlap_minutes(start_min, end_min, 19 * 60, 6 * 60)
    total_hours = round(total_min / 60, 2)
    night_hours = round(night_min / 60, 2)
    base_hours = round(max(total_hours - night_hours, 0), 2)

    # Determinar si el operador tenía turno asignado en el módulo turnos
    turno_base = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == payload.agente_id,
        HorasMensuales.anio == payload.anio,
        HorasMensuales.mes == payload.mes,
        HorasMensuales.dia == payload.dia,
        HorasMensuales.modulo_calendario == DEFAULT_CALENDAR_MODULE,
        HorasMensuales.turno_id.isnot(None),
    ).first()

    clase = (payload.clase_sobretiempo or "").strip()
    if clase == "100":
        horas_100 = total_hours
        horas_50 = 0.0
        horas_25 = 0.0
    elif clase == "50":
        horas_100 = 0.0
        horas_50 = total_hours
        horas_25 = 0.0
    elif clase == "25":
        horas_100 = 0.0
        horas_50 = 0.0
        horas_25 = total_hours
    else:
        horas_100 = base_hours if not turno_base else 0.0
        horas_50 = base_hours if turno_base else 0.0
        horas_25 = night_hours

    data = dict(
        agente_id=payload.agente_id,
        anio=payload.anio,
        mes=payload.mes,
        dia=payload.dia,
        turno_id=None,
        motivo_id=payload.motivo_id,
        modulo_calendario="sobretiempos",
        horas_extras=horas_100,
        horas_suplementarias=horas_50,
        horas_100=horas_100,
        horas_50=horas_50,
        horas_nocturnas=horas_25,
        horas_25=horas_25,
        hora_inicio=hora_inicio,
        hora_fin=hora_fin,
    )

    existing = db.query(HorasMensuales).filter(
        HorasMensuales.agente_id == payload.agente_id,
        HorasMensuales.anio == payload.anio,
        HorasMensuales.mes == payload.mes,
        HorasMensuales.dia == payload.dia,
        HorasMensuales.modulo_calendario == "sobretiempos",
    ).first()

    if existing:
        for key, value in data.items():
            setattr(existing, key, value)
        db.commit()
        db.refresh(existing)
        return {"accion": "updated", "registro": existing}

    hm = HorasMensuales(**data)
    db.add(hm)
    db.commit()
    db.refresh(hm)
    return {"accion": "created", "registro": hm}


@router.post("/recalcular-todas")
def recalcular_horas_reales(
    anio: int | None = Query(None),
    mes: int | None = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(HorasMensuales)
    if anio is not None:
        query = query.filter(HorasMensuales.anio == anio)
    if mes is not None:
        query = query.filter(HorasMensuales.mes == mes)
    query = query.filter(HorasMensuales.modulo_calendario.notin_(tuple(METRICAS_MODULOS_EXCLUIDOS_GENERAL)))

    registros = query.all()
    if not registros:
        return {"ok": True, "actualizados": 0, "mensaje": "No hay registros para recalcular."}

    turnos = {t.id: t for t in db.query(Turno).all()}
    actualizados = 0

    for hm in registros:
        bloque = _calcular_bloque_horas(turnos.get(hm.turno_id))
        hm.horas_extras = bloque["horas_extras"]
        hm.horas_suplementarias = bloque["horas_suplementarias"]
        hm.horas_100 = bloque["horas_100"]
        hm.horas_50 = bloque["horas_50"]
        hm.horas_nocturnas = bloque["horas_nocturnas"]
        hm.horas_25 = bloque["horas_25"]
        actualizados += 1

    db.commit()
    return {
        "ok": True,
        "actualizados": actualizados,
        "filtro": {"anio": anio, "mes": mes},
        "mensaje": "Horas recalculadas usando turnos reales."
    }


