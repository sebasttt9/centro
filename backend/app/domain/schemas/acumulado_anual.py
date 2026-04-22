from pydantic import BaseModel, ConfigDict


class AcumuladoAnualBase(BaseModel):
    agente_id: int
    anio: int
    total_horas_extras: float = 0
    total_horas_suplementarias: float = 0
    total_horas_100: float = 0
    total_horas_50: float = 0
    total_horas_nocturnas: float = 0
    total_horas_25: float = 0
    total_horas_100_sin_nocturnas: float = 0

class AcumuladoAnualCreate(AcumuladoAnualBase):
    pass

class AcumuladoAnualRead(AcumuladoAnualBase):
    id: int
    model_config = ConfigDict(from_attributes=True)
