from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.domain.models.auditoria import Auditoria
from app.domain.models.usuario import Usuario


def _safe_json(value: Any) -> str:
    text = str(value)
    if len(text) > 1500:
        return text[:1500] + "...(truncado)"
    return text


def register_audit_event(
    db: Session,
    user: Usuario | None,
    action: str,
    description: str,
    *,
    commit: bool = True,
) -> None:
    entry = Auditoria(
        usuario_id=user.id if user else None,
        accion=_safe_json(action),
        descripcion=_safe_json(description),
        fecha=datetime.utcnow(),
    )
    db.add(entry)
    if commit:
        db.commit()
