from pydantic import BaseModel, ConfigDict
from datetime import datetime
from typing import Optional

class AuditoriaBase(BaseModel):
    usuario_id: Optional[int] = None
    accion: str
    descripcion: Optional[str] = None
    fecha: Optional[datetime] = None

class AuditoriaCreate(AuditoriaBase):
    pass

class AuditoriaRead(AuditoriaBase):
    id: int
    model_config = ConfigDict(from_attributes=True)
