from pydantic import BaseModel, ConfigDict

class RolBase(BaseModel):
    nombre: str

    model_config = ConfigDict(from_attributes=True)

class RolCreate(RolBase):
    pass

class RolRead(RolBase):
    id: int
