from pydantic import BaseModel, ConfigDict, field_validator, field_serializer
from datetime import time
import re


def _parse_time(v: object) -> time:
    """Accept time objects or 'HH:MM' / 'HH:MM:SS' strings."""
    if isinstance(v, time):
        return v
    if isinstance(v, str):
        m = re.match(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$", v.strip())
        if m:
            h, mn, s = int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)
            return time(h, mn, s)
    raise ValueError(f"Formato de hora inválido: {v!r}. Use HH:MM o HH:MM:SS")


class FranjaHorariaBase(BaseModel):
    nombre: str
    hora_inicio: time
    hora_fin: time
    orden: int = 0
    activo: bool = True

    model_config = ConfigDict(from_attributes=True)

    @field_validator("hora_inicio", "hora_fin", mode="before")
    @classmethod
    def parse_time_field(cls, v: object) -> time:
        return _parse_time(v)


class FranjaHorariaCreate(FranjaHorariaBase):
    pass


class FranjaHorariaUpdate(BaseModel):
    nombre: str | None = None
    hora_inicio: time | None = None
    hora_fin: time | None = None
    orden: int | None = None
    activo: bool | None = None

    model_config = ConfigDict(from_attributes=True)

    @field_validator("hora_inicio", "hora_fin", mode="before")
    @classmethod
    def parse_time_field(cls, v: object) -> time | None:
        if v is None:
            return v
        return _parse_time(v)


class FranjaHorariaRead(FranjaHorariaBase):
    id: int

    @field_serializer("hora_inicio", "hora_fin")
    def serialize_time(self, value: time) -> str:
        return value.strftime("%H:%M:%S")
