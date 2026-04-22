import base64
import re
import smtplib
import logging
from email.message import EmailMessage

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.domain.models.destinatario_correo import DestinatarioCorreo
from app.domain.models.historial_correo import HistorialCorreo
from app.domain.models.usuario import Usuario
from app.domain.schemas.correo_historial import (
    DestinatarioCorreoCreate,
    DestinatarioCorreoRead,
    DestinatarioCorreoUpdate,
    HistorialCorreoRead,
)
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user
from app.settings import settings


router = APIRouter(
    prefix="/calendario-compartir",
    tags=["calendario-compartir"],
    dependencies=[Depends(get_current_user)],
)

logger = logging.getLogger("uvicorn.error")


EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class CalendarioCorreoPayload(BaseModel):
    destinatarios: list[str] = Field(min_length=1)
    asunto: str = Field(min_length=3, max_length=180)
    imagen_base64: str = Field(min_length=100)
    nombre_archivo: str = Field(default="calendario.png", max_length=120)
    modulo_calendario: str | None = Field(default=None, max_length=50)


@router.post("/enviar")
def enviar_calendario(
    payload: CalendarioCorreoPayload,
    current_user: Usuario = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not settings.SMTP_HOST or not settings.SMTP_FROM_EMAIL:
        raise HTTPException(status_code=500, detail="SMTP no configurado en el servidor")

    destinatarios = [d.strip() for d in payload.destinatarios if d and d.strip()]
    if not destinatarios or any(not EMAIL_REGEX.match(d) for d in destinatarios):
        raise HTTPException(status_code=400, detail="Destinatarios de correo inválidos")

    base64_data = payload.imagen_base64.strip()
    if "," in base64_data and base64_data.startswith("data:"):
        base64_data = base64_data.split(",", 1)[1]

    try:
        image_bytes = base64.b64decode(base64_data, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Imagen base64 inválida") from exc

    if len(image_bytes) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="La imagen supera el límite de 8MB")

    filename = (payload.nombre_archivo or "calendario.png").strip()
    if not filename.lower().endswith(".png"):
        filename = f"{filename}.png"

    message = EmailMessage()
    message["Subject"] = payload.asunto.strip()
    message["From"] = settings.SMTP_FROM_EMAIL
    message["To"] = ", ".join(destinatarios)
    message.set_content(
        "Adjunto se encuentra el calendario en formato imagen (PNG)."
    )
    message.add_attachment(image_bytes, maintype="image", subtype="png", filename=filename)

    historial = HistorialCorreo(
        usuario_id=current_user.id if current_user else None,
        modulo_calendario=(payload.modulo_calendario or "").strip() or None,
        asunto=payload.asunto.strip(),
        destinatarios=", ".join(destinatarios),
        estado="PENDIENTE",
        detalle_error=None,
    )
    db.add(historial)
    db.flush()

    try:
        if settings.SMTP_USE_SSL:
            with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20) as smtp:
                if settings.SMTP_USERNAME:
                    smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20) as smtp:
                if settings.SMTP_USE_TLS:
                    smtp.starttls()
                if settings.SMTP_USERNAME:
                    smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                smtp.send_message(message)
        historial.estado = "ENVIADO"
        historial.detalle_error = None
        db.commit()
    except Exception as exc:
        historial.estado = "ERROR"
        historial.detalle_error = "Error SMTP al enviar correo"
        db.commit()
        logger.exception("Error SMTP al enviar calendario. historial_id=%s", historial.id)
        raise HTTPException(status_code=500, detail="No se pudo enviar el correo en este momento.") from exc

    return {"ok": True, "destinatarios": destinatarios, "historial_id": historial.id}


@router.get("/destinatarios", response_model=list[DestinatarioCorreoRead])
def listar_destinatarios(
    activos_solo: bool = True,
    db: Session = Depends(get_db),
):
    query = db.query(DestinatarioCorreo)
    if activos_solo:
        query = query.filter(DestinatarioCorreo.activo == True)  # noqa: E712
    return query.order_by(DestinatarioCorreo.email.asc()).all()


@router.post("/destinatarios", response_model=DestinatarioCorreoRead)
def crear_destinatario(
    payload: DestinatarioCorreoCreate,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    if not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Correo inválido")
    existe = db.query(DestinatarioCorreo).filter(DestinatarioCorreo.email == email).first()
    if existe:
        raise HTTPException(status_code=400, detail="El correo ya está registrado")
    nuevo = DestinatarioCorreo(
        email=email,
        nombre=(payload.nombre or "").strip() or None,
        activo=bool(payload.activo),
    )
    db.add(nuevo)
    db.commit()
    db.refresh(nuevo)
    return nuevo


@router.put("/destinatarios/{destinatario_id}", response_model=DestinatarioCorreoRead)
def actualizar_destinatario(
    destinatario_id: int,
    payload: DestinatarioCorreoUpdate,
    db: Session = Depends(get_db),
):
    destinatario = db.query(DestinatarioCorreo).filter(DestinatarioCorreo.id == destinatario_id).first()
    if not destinatario:
        raise HTTPException(status_code=404, detail="Destinatario no encontrado")
    if payload.nombre is not None:
        destinatario.nombre = payload.nombre.strip() or None
    if payload.activo is not None:
        destinatario.activo = bool(payload.activo)
    db.commit()
    db.refresh(destinatario)
    return destinatario


@router.get("/historial", response_model=list[HistorialCorreoRead])
def listar_historial(
    limite: int = 100,
    db: Session = Depends(get_db),
):
    limite_seguro = 100 if limite <= 0 else min(limite, 500)
    return (
        db.query(HistorialCorreo)
        .order_by(HistorialCorreo.id.desc())
        .limit(limite_seguro)
        .all()
    )


@router.delete("/historial/{historial_id}")
def eliminar_historial_item(
    historial_id: int,
    db: Session = Depends(get_db),
):
    item = db.query(HistorialCorreo).filter(HistorialCorreo.id == historial_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Registro de historial no encontrado")
    db.delete(item)
    db.commit()
    return {"ok": True, "eliminado_id": historial_id}


@router.delete("/historial")
def limpiar_historial(
    mantener_ultimos: int = 0,
    db: Session = Depends(get_db),
):
    conservar = max(0, int(mantener_ultimos or 0))
    if conservar > 0:
        ids_a_conservar = [
            row_id
            for (row_id,) in (
                db.query(HistorialCorreo.id)
                .order_by(HistorialCorreo.id.desc())
                .limit(conservar)
                .all()
            )
        ]
        query = db.query(HistorialCorreo)
        if ids_a_conservar:
            query = query.filter(~HistorialCorreo.id.in_(ids_a_conservar))
        eliminados = query.delete(synchronize_session=False)
        db.commit()
        return {"ok": True, "eliminados": int(eliminados), "mantenidos": conservar}

    eliminados = db.query(HistorialCorreo).delete(synchronize_session=False)
    db.commit()
    return {"ok": True, "eliminados": int(eliminados), "mantenidos": 0}
