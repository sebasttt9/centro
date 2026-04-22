from sqlalchemy import Column, Integer, String, Enum, ForeignKey
from app.infrastructure.db.database import Base
from app.domain.schemas.solicitudes_motivo import SolicitudEstado

class SolicitudMotivo(Base):
    __tablename__ = "solicitudes_motivo"

    id = Column(Integer, primary_key=True, index=True)
    estado = Column(Enum(SolicitudEstado, native_enum=True), nullable=False)
    anio = Column(Integer, nullable=False)
    mes = Column(Integer, nullable=False)
    dia = Column(Integer, nullable=True)
    motivo = Column(String(255), nullable=False)
    descripcion = Column(String(255), nullable=True)
    tipo = Column(String(50), nullable=False)
    motivo_id = Column(Integer, ForeignKey("motivos.id"), nullable=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"), nullable=False)
    agente_cambio_id = Column(Integer, ForeignKey("agentes.id"), nullable=True)
    fecha_inicial = Column(String(10), nullable=True)  
    fecha_final = Column(String(10), nullable=True)  
    turno_id = Column(Integer, ForeignKey("turnos.id"), nullable=True)
    comentario = Column(String(255), nullable=True)  
    modulo_calendario = Column(String(50), nullable=False, default="turnos")