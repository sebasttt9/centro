from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime
from typing import Optional


class HoraBase(BaseModel):
    agente_id: int = Field(..., description="ID del agente")
    fecha: datetime = Field(default_factory=datetime.utcnow, description="Fecha del registro")
    horas_trabajadas: float = Field(..., gt=0, description="Horas trabajadas (debe ser > 0)")
    tipo_hora: str = Field(default="normal", description="Tipo: normal, extra, festivo, etc")
    descripcion: Optional[str] = Field(None, description="Descripción adicional")


class HoraCreate(HoraBase):
    """Schema para crear una nueva hora"""
    pass


class HoraUpdate(BaseModel):
    """Schema para actualizar una hora"""
    horas_trabajadas: Optional[float] = Field(None, gt=0)
    tipo_hora: Optional[str] = None
    descripcion: Optional[str] = None


class HoraRead(HoraBase):
    """Schema para leer/responder una hora"""
    id: int
    creado_en: datetime
    actualizado_en: datetime

    model_config = ConfigDict(from_attributes=True)
