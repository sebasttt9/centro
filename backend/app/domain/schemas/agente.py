from pydantic import BaseModel, ConfigDict, Field
from typing import Optional

class AgenteBase(BaseModel):
    nombre: str
    apellido: str
    legajo: str
    activo: bool
    calendarios_habilitados: list[str] = Field(
        default_factory=lambda: [
            "turnos",
            "sobretiempos",
            "subsistencias",
            "vacaciones",
            "bitacora",
            "reclamos_en_linea",
            "servicios_en_linea",
        ]
    )

class AgenteCreate(AgenteBase):
    pass

class AgenteRead(AgenteBase):
    id: int
    creado_en: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)
