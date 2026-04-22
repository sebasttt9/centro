from sqlalchemy import Column, Integer, ForeignKey, Numeric, TIMESTAMP, UniqueConstraint
from app.infrastructure.db.database import Base

class ResumenMotivo(Base):
    __tablename__ = "resumen_motivo"
    id = Column(Integer, primary_key=True, index=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"))
    anio = Column(Integer, nullable=False)
    mes = Column(Integer, nullable=False)
    motivo_id = Column(Integer, ForeignKey("motivos.id"))
    horas = Column(Numeric(5,2), default=0)
    costo = Column(Numeric(10,2), default=0)
    creado_en = Column(TIMESTAMP)
    __table_args__ = (UniqueConstraint('agente_id', 'anio', 'mes', 'motivo_id', name='_agente_mes_motivo_uc'),)
