from pydantic import BaseModel, ConfigDict, model_validator
from typing import Literal, Optional
from enum import Enum

class SolicitudEstado(str, Enum):
    PENDIENTE = "PENDIENTE"
    APROBADA = "APROBADA"
    RECHAZADA = "RECHAZADA"

SolicitudTipo = Literal["vacaciones", "cambio_turno"]

class SolicitudMotivoBase(BaseModel):
    tipo: SolicitudTipo
    motivo_id: Optional[int] = None  
    agente_id: int
    anio: int
    mes: int
    dia: int
    fecha_inicial: Optional[str] = None  
    fecha_final: Optional[str] = None    
    agente_cambio_id: Optional[int] = None
    turno_id: Optional[int] = None
    comentario: Optional[str] = None
    modulo_calendario: str = "turnos"

class SolicitudMotivoCreate(SolicitudMotivoBase):
    @model_validator(mode="after")
    def validar_por_tipo(self):
        if self.tipo == "cambio_turno":
            if not self.agente_cambio_id:
                raise ValueError("Para cambio de turno debes enviar agente_cambio_id")
            if self.agente_cambio_id == self.agente_id:
                raise ValueError("El operador de cambio debe ser diferente al solicitante")
            if not self.fecha_inicial:
                raise ValueError("Para cambio de turno debes enviar fecha_inicial")
            if self.turno_id is not None:
                raise ValueError("Para cambio de turno no se acepta turno_id")
        elif self.tipo == "vacaciones":
            if not self.fecha_inicial or not self.fecha_final:
                raise ValueError("Para vacaciones debes enviar fecha_inicial y fecha_final")
        return self

class SolicitudMotivoRead(SolicitudMotivoBase):
    id: int
    estado: SolicitudEstado
    model_config = ConfigDict(from_attributes=True)

