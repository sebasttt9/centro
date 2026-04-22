
from fastapi import APIRouter, HTTPException, Query, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.infrastructure.db.database import get_db
from app.domain.models.acumulado_anual import AcumuladoAnual
from app.domain.schemas.acumulado_anual import AcumuladoAnualCreate, AcumuladoAnualRead
from typing import List
from app.domain.models.horas_mensuales import HorasMensuales
from app.infrastructure.security.jwt import require_admin_user


router = APIRouter(prefix="/acumulado-anual", tags=["acumulado-anual"], dependencies=[Depends(require_admin_user)])


def _hours_to_hms(hours_value: float) -> str:
    total_seconds = int(round((hours_value or 0) * 3600))
    sign = "-" if total_seconds < 0 else ""
    total_seconds = abs(total_seconds)
    hh = total_seconds // 3600
    mm = (total_seconds % 3600) // 60
    ss = total_seconds % 60
    return f"{sign}{hh:02d}:{mm:02d}:{ss:02d}"


def _parse_horas_turno(turno) -> float:
    if not turno:
        return 0.0

    valor_hora = (turno.hora or "").strip()
    if valor_hora:
        valor_normalizado = valor_hora.replace(",", ".")
        try:
            return float(valor_normalizado)
        except Exception:
            pass

        if ":" in valor_hora:
            partes = valor_hora.split(":")
            try:
                horas = int(partes[0]) if len(partes) > 0 else 0
                minutos = int(partes[1]) if len(partes) > 1 else 0
                segundos = int(partes[2]) if len(partes) > 2 else 0
                return horas + (minutos / 60) + (segundos / 3600)
            except Exception:
                pass

    if turno.hora_inicio and turno.hora_fin:
        inicio = (turno.hora_inicio.hour * 60) + turno.hora_inicio.minute
        fin = (turno.hora_fin.hour * 60) + turno.hora_fin.minute
        diff = fin - inicio
        if diff < 0:
            diff += 24 * 60
        return diff / 60

    return 0.0

@router.post("/recalcular", summary="Recalcula y actualiza el acumulado anual para todos los agentes y años")
def recalcular_acumulado_anual(anio: int | None = Query(None), db: Session = Depends(get_db)):
    agentes_anios_query = db.query(HorasMensuales.agente_id, HorasMensuales.anio).distinct()
    if anio is not None:
        agentes_anios_query = agentes_anios_query.filter(HorasMensuales.anio == anio)
    agentes_anios = agentes_anios_query.all()
    resultados = []
    for agente_id, anio in agentes_anios:
        # Recalcular por tipo de turno
        horas = db.query(HorasMensuales).filter(HorasMensuales.agente_id == agente_id, HorasMensuales.anio == anio).all()
        total_horas_extras = 0
        total_horas_suplementarias = 0
        total_horas_100 = 0
        total_horas_50 = 0
        total_horas_nocturnas = 0
        total_horas_25 = 0
        from app.domain.models.turno import Turno
        for h in horas:
            turno = db.query(Turno).filter(Turno.id == h.turno_id).first() if h.turno_id else None
            horas_valor = _parse_horas_turno(turno)
            codigo = turno.codigo.upper() if turno and turno.codigo else ""
            nombre = (turno.nombre or "").lower() if turno else ""
            # Vacaciones / sin turno: se omiten del acumulado
            if codigo in ["V", "ST"] or "vacacion" in nombre or "sin turno" in nombre:
                continue
            # Feriado
            if codigo == "F" or "feriado" in nombre:
                total_horas_100 += horas_valor
            # Nocturno
            elif codigo == "N" or "nocturno" in nombre:
                total_horas_nocturnas += horas_valor
                total_horas_50 += horas_valor
            # Suplementario
            elif codigo == "S" or "suplementaria" in nombre:
                total_horas_suplementarias += horas_valor
                total_horas_25 += horas_valor
            # Ordinario
            elif codigo == "O" or "ordinario" in nombre:
                total_horas_extras += horas_valor
            # Otros turnos: asignar como extras
            else:
                total_horas_extras += horas_valor
        acumulado = db.query(AcumuladoAnual).filter(
            AcumuladoAnual.agente_id == agente_id,
            AcumuladoAnual.anio == anio
        ).first()
        if not acumulado:
            acumulado = AcumuladoAnual(
                agente_id=agente_id,
                anio=anio
            )
            db.add(acumulado)
        acumulado.total_horas_extras = total_horas_extras
        acumulado.total_horas_suplementarias = total_horas_suplementarias
        acumulado.total_horas_100 = total_horas_100
        acumulado.total_horas_50 = total_horas_50
        acumulado.total_horas_nocturnas = total_horas_nocturnas
        acumulado.total_horas_25 = total_horas_25
        acumulado.total_horas_100_sin_nocturnas = max(0.0, total_horas_100 - total_horas_nocturnas)
        resultados.append({
            "agente_id": agente_id,
            "anio": anio,
            "total_horas_extras": acumulado.total_horas_extras,
            "total_horas_extras_hms": _hours_to_hms(float(acumulado.total_horas_extras or 0)),
            "total_horas_suplementarias": acumulado.total_horas_suplementarias,
            "total_horas_suplementarias_hms": _hours_to_hms(float(acumulado.total_horas_suplementarias or 0)),
            "total_horas_100": acumulado.total_horas_100,
            "total_horas_100_hms": _hours_to_hms(float(acumulado.total_horas_100 or 0)),
            "total_horas_50": acumulado.total_horas_50,
            "total_horas_50_hms": _hours_to_hms(float(acumulado.total_horas_50 or 0)),
            "total_horas_nocturnas": acumulado.total_horas_nocturnas,
            "total_horas_nocturnas_hms": _hours_to_hms(float(acumulado.total_horas_nocturnas or 0)),
            "total_horas_25": acumulado.total_horas_25,
            "total_horas_25_hms": _hours_to_hms(float(acumulado.total_horas_25 or 0)),
            "total_horas_100_sin_nocturnas": acumulado.total_horas_100_sin_nocturnas,
            "total_horas_100_sin_nocturnas_hms": _hours_to_hms(float(acumulado.total_horas_100_sin_nocturnas or 0))
        })
    db.commit()
    return {"actualizados": resultados}

@router.get("/", response_model=List[AcumuladoAnualRead])
def listar_acumulado_anual(anio: int = Query(None), db: Session = Depends(get_db)):
    query = db.query(AcumuladoAnual)
    if anio is not None:
        query = query.filter(AcumuladoAnual.anio == anio)
    return query.all()

@router.post("/", response_model=AcumuladoAnualRead)
def crear_acumulado_anual(acumulado: AcumuladoAnualCreate, db: Session = Depends(get_db)):
    nuevo_acumulado = AcumuladoAnual(**acumulado.model_dump())
    db.add(nuevo_acumulado)
    db.commit()
    db.refresh(nuevo_acumulado)
    return nuevo_acumulado

@router.get("/{acumulado_id}", response_model=AcumuladoAnualRead)
def obtener_acumulado_anual(acumulado_id: int, db: Session = Depends(get_db)):
    acumulado = db.query(AcumuladoAnual).filter(AcumuladoAnual.id == acumulado_id).first()
    if not acumulado:
        raise HTTPException(status_code=404, detail="Acumulado anual no encontrado")
    return acumulado

@router.put("/{acumulado_id}", response_model=AcumuladoAnualRead)
def actualizar_acumulado_anual(acumulado_id: int, acumulado: AcumuladoAnualCreate, db: Session = Depends(get_db)):
    acumulado_existente = db.query(AcumuladoAnual).filter(AcumuladoAnual.id == acumulado_id).first()
    if not acumulado_existente:
        raise HTTPException(status_code=404, detail="Acumulado anual no encontrado")
    for key, value in acumulado.model_dump().items():
        setattr(acumulado_existente, key, value)
    db.commit()
    db.refresh(acumulado_existente)
    return acumulado_existente

@router.delete("/{acumulado_id}")
def eliminar_acumulado_anual(acumulado_id: int, db: Session = Depends(get_db)):
    acumulado = db.query(AcumuladoAnual).filter(AcumuladoAnual.id == acumulado_id).first()
    if not acumulado:
        raise HTTPException(status_code=404, detail="Acumulado anual no encontrado")
    db.delete(acumulado)
    db.commit()
    return {"ok": True}
