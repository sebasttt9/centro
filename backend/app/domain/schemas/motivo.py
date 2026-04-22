from pydantic import BaseModel, ConfigDict
from typing import Optional

class MotivoBase(BaseModel):
    nombre: str
    descripcion: Optional[str] = None

class MotivoCreate(MotivoBase):
    pass

class MotivoRead(MotivoBase):
    id: int
    model_config = ConfigDict(from_attributes=True)
