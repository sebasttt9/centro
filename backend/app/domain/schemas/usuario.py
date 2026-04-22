from pydantic import BaseModel, ConfigDict
from typing import Optional

class UsuarioBase(BaseModel):
    username: str
    nombre: str
    apellido: str
    rol_id: int
    activo: bool

class UsuarioCreate(UsuarioBase):
    password: str


class UsuarioUpdate(BaseModel):
    nombre: Optional[str] = None
    apellido: Optional[str] = None
    rol_id: Optional[int] = None
    activo: Optional[bool] = None
    password: Optional[str] = None

class UsuarioRead(UsuarioBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

class UsuarioLogin(BaseModel):
    username: str
    password: str
