from datetime import date
from pydantic import BaseModel, ConfigDict, field_validator


VALID_SHIFT_CLASSES = {"4-2", "5-2"}


class AsignacionCalendarioBase(BaseModel):
    agente_id: int
    modulo_calendario: str
    clase_turno: str | None = None
    fecha_inicio: date | None = None
    fecha_fin: date | None = None
    activo: bool = True

    @field_validator("clase_turno")
    @classmethod
    def validate_clase_turno(cls, value: str | None) -> str | None:
        if value is None:
            return value
        if value not in VALID_SHIFT_CLASSES:
            raise ValueError("La clase de turno debe ser '4-2' o '5-2'")
        return value


class AsignacionCalendarioCreate(AsignacionCalendarioBase):
    codigo_identificacion: str | None = None
    color_identificacion: str | None = None


class AsignacionCalendarioRead(AsignacionCalendarioBase):
    id: int
    clase_turno: str
    codigo_identificacion: str
    color_identificacion: str
    fecha_fin: date
    model_config = ConfigDict(from_attributes=True)
