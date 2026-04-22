from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DestinatarioCorreoCreate(BaseModel):
    email: str = Field(min_length=6, max_length=180)
    nombre: str | None = Field(default=None, max_length=120)
    activo: bool = True


class DestinatarioCorreoRead(BaseModel):
    id: int
    email: str
    nombre: str | None = None
    activo: bool
    creado_en: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class DestinatarioCorreoUpdate(BaseModel):
    nombre: str | None = Field(default=None, max_length=120)
    activo: bool | None = None


class HistorialCorreoRead(BaseModel):
    id: int
    usuario_id: int | None = None
    modulo_calendario: str | None = None
    asunto: str
    destinatarios: str
    estado: str
    detalle_error: str | None = None
    creado_en: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
