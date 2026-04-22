from sqlalchemy import Column, Integer, String, Date, Boolean, TIMESTAMP, ForeignKey
from app.infrastructure.db.database import Base


class AsignacionCalendario(Base):
    __tablename__ = "asignaciones_calendario"

    id = Column(Integer, primary_key=True, index=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"), nullable=False, index=True)
    modulo_calendario = Column(String(50), nullable=False, index=True)
    clase_turno = Column(String(10), nullable=False)
    codigo_identificacion = Column(String(20), nullable=False)
    color_identificacion = Column(String(20), nullable=False)
    fecha_inicio = Column(Date, nullable=False)
    fecha_fin = Column(Date, nullable=False)
    activo = Column(Boolean, nullable=False, default=True)
    creado_en = Column(TIMESTAMP)
