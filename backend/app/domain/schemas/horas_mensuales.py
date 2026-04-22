from pydantic import BaseModel, ConfigDict
from typing import Optional

class HorasMensualesBase(BaseModel):
    agente_id: int
    anio: int
    mes: int
    dia: int
    turno_id: Optional[int] = None
    motivo_id: Optional[int] = None
    modulo_calendario: str = "turnos"
    es_cambio_turno: Optional[bool] = False
    hora_inicio: Optional[str] = None
    hora_fin: Optional[str] = None

class HorasMensualesCreate(HorasMensualesBase):
    pass

class HorasMensualesRead(HorasMensualesBase):
    id: int
    model_config = ConfigDict(from_attributes=True)


class SobretiempoCreate(BaseModel):
    agente_id: int
    anio: int
    mes: int
    dia: int
    hora_inicio: str
    hora_fin: str
    motivo_id: Optional[int] = None
    clase_sobretiempo: Optional[str] = None


class SubsistenciaInvalidaToggle(BaseModel):
    agente_id: int
    anio: int
    mes: int
    dia: int
    invalida: bool
    modulo_calendario: Optional[str] = None
    hora_inicio_real: Optional[str] = None
    hora_fin_real: Optional[str] = None
