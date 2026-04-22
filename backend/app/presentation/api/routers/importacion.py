
from fastapi import APIRouter, UploadFile, File, HTTPException, Depends
import pandas as pd
from io import BytesIO
from pandas.api.types import is_numeric_dtype
from sqlalchemy.orm import Session
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import require_admin_user
from app.domain.models.acumulado_anual import AcumuladoAnual
from app.settings import settings

router = APIRouter(prefix="/importacion", tags=["importacion"], dependencies=[Depends(require_admin_user)])


@router.post("/acumulado-anual")
def importar_acumulado_anual(file: UploadFile = File(...), db: Session = Depends(get_db)):
    filename = (file.filename or "").lower()
    if not filename.endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Archivo no soportado")
    raw_content = file.file.read()
    if not raw_content:
        raise HTTPException(status_code=400, detail="El archivo está vacío")
    if len(raw_content) > settings.IMPORT_MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Archivo demasiado grande. Máximo permitido: {settings.IMPORT_MAX_BYTES} bytes",
        )
    try:
        df = pd.read_excel(BytesIO(raw_content))
    except Exception:
        raise HTTPException(status_code=400, detail="No se pudo leer el Excel. Verifique formato y contenido")

    required_cols = {"agente_id", "anio", "total_horas_extras", "total_horas_suplementarias", "total_horas_100", "total_horas_50", "total_horas_nocturnas", "total_horas_25", "total_horas_100_sin_nocturnas"}
    if not required_cols.issubset(df.columns):
        raise HTTPException(status_code=400, detail=f"Faltan columnas requeridas: {required_cols - set(df.columns)}")
    if df.empty:
        raise HTTPException(status_code=400, detail="El archivo no contiene filas para importar")

    numeric_cols = [
        "agente_id",
        "anio",
        "total_horas_extras",
        "total_horas_suplementarias",
        "total_horas_100",
        "total_horas_50",
        "total_horas_nocturnas",
        "total_horas_25",
        "total_horas_100_sin_nocturnas",
    ]
    for col in numeric_cols:
        if not is_numeric_dtype(df[col]):
            converted = pd.to_numeric(df[col], errors="coerce")
            if converted.isna().any():
                raise HTTPException(status_code=400, detail=f"Columna {col} contiene valores no numéricos")
            df[col] = converted

    actualizados = 0
    creados = 0

    try:
        for _, row in df.iterrows():
            agente_id = int(row["agente_id"])
            anio = int(row["anio"])

            existing = db.query(AcumuladoAnual).filter(
                AcumuladoAnual.agente_id == agente_id,
                AcumuladoAnual.anio == anio,
            ).first()

            valores = {
                "total_horas_extras": float(row["total_horas_extras"] or 0),
                "total_horas_suplementarias": float(row["total_horas_suplementarias"] or 0),
                "total_horas_100": float(row["total_horas_100"] or 0),
                "total_horas_50": float(row["total_horas_50"] or 0),
                "total_horas_nocturnas": float(row["total_horas_nocturnas"] or 0),
                "total_horas_25": float(row["total_horas_25"] or 0),
                "total_horas_100_sin_nocturnas": float(row["total_horas_100_sin_nocturnas"] or 0),
            }

            if existing:
                for key, value in valores.items():
                    setattr(existing, key, value)
                actualizados += 1
            else:
                nuevo = AcumuladoAnual(
                    agente_id=agente_id,
                    anio=anio,
                    **valores,
                )
                db.add(nuevo)
                creados += 1
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Archivo con estructura inválida o datos inconsistentes")

    db.commit()
    return {"detail": "Importación completada", "creados": creados, "actualizados": actualizados}
