from sqlalchemy import Column, Integer, ForeignKey, Numeric, TIMESTAMP, UniqueConstraint
from app.infrastructure.db.database import Base

class AcumuladoAnual(Base):
    __tablename__ = "acumulado_anual"
    id = Column(Integer, primary_key=True, index=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"))
    anio = Column(Integer, nullable=False)
    total_horas_extras = Column(Numeric(6,2), default=0)
    total_horas_suplementarias = Column(Numeric(6,2), default=0)
    total_horas_100 = Column(Numeric(6,2), default=0)
    total_horas_50 = Column(Numeric(6,2), default=0)
    total_horas_nocturnas = Column(Numeric(6,2), default=0)
    total_horas_25 = Column(Numeric(6,2), default=0)
    total_horas_100_sin_nocturnas = Column(Numeric(6,2), default=0)
    creado_en = Column(TIMESTAMP)
    __table_args__ = (UniqueConstraint('agente_id', 'anio', name='_agente_anio_uc'),)
