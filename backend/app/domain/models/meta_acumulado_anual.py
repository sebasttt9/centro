from sqlalchemy import Column, Integer, ForeignKey, Numeric, Boolean, TIMESTAMP, UniqueConstraint
from app.infrastructure.db.database import Base


class MetaAcumuladoAnual(Base):
    __tablename__ = "metas_acumulado_anual"

    id = Column(Integer, primary_key=True, index=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"), nullable=False)
    meta_anual_horas = Column(Numeric(7, 2), nullable=False)
    limite_multiplicador = Column(Numeric(4, 2), nullable=False, default=1.2)
    umbral_riesgo = Column(Numeric(4, 2), nullable=False, default=1.1)
    activo = Column(Boolean, default=True)
    creado_en = Column(TIMESTAMP)

    __table_args__ = (
        UniqueConstraint('agente_id', name='_meta_acumulado_agente_uc'),
    )
