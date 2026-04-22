from pydantic import BaseModel, ConfigDict

class ResumenMotivoBase(BaseModel):
    agente_id: int
    motivo_id: int
    mes: int
    anio: int
    horas: float

class ResumenMotivoCreate(ResumenMotivoBase):
    pass

class ResumenMotivoRead(ResumenMotivoBase):
    id: int
    model_config = ConfigDict(from_attributes=True)
