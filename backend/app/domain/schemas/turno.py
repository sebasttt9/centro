from pydantic import BaseModel, ConfigDict
from datetime import time


class TurnoBase(BaseModel):
    codigo: str
    hora: str | None = None
    hora_inicio: time
    hora_fin: time
    color: str | None = None
    nombre: str | None = None
    modulo_calendario: str = "turnos"

    model_config = ConfigDict(from_attributes=True)

    @staticmethod
    def time_to_string(value: time) -> str:
        return value.strftime("%H:%M:%S") if value else None


class TurnoCreate(TurnoBase):
    pass


class TurnoRead(TurnoBase):
    id: int
    hora: str

    @staticmethod
    def from_orm(obj):
        data = obj.__dict__.copy()
        data["hora_inicio"] = TurnoBase.time_to_string(obj.hora_inicio)
        data["hora_fin"] = TurnoBase.time_to_string(obj.hora_fin)
        return TurnoRead(**data)
