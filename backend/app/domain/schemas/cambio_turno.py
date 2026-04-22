from pydantic import BaseModel, ConfigDict
from typing import Optional
from datetime import datetime

class CambioTurnoBase(BaseModel):
    solicitante_id: int
    receptor_id: int
    fecha: datetime
    motivo_id: Optional[int] = None

class CambioTurnoCreate(CambioTurnoBase):
    pass

class CambioTurnoRead(CambioTurnoBase):
    id: int
    creado_en: Optional[datetime]
    model_config = ConfigDict(from_attributes=True)
