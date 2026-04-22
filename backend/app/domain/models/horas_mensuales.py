from sqlalchemy import Column, Integer, ForeignKey, Numeric, TIMESTAMP, UniqueConstraint, Boolean, String, Time
from app.infrastructure.db.database import Base

class HorasMensuales(Base):
    __tablename__ = "horas_mensuales"
    id = Column(Integer, primary_key=True, index=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"))
    anio = Column(Integer, nullable=False)
    mes = Column(Integer, nullable=False)
    dia = Column(Integer, nullable=False)
    turno_id = Column(Integer, ForeignKey("turnos.id"))
    motivo_id = Column(Integer, ForeignKey("motivos.id"))
    horas_extras = Column(Numeric(5,2), default=0)
    horas_suplementarias = Column(Numeric(5,2), default=0)
    horas_100 = Column(Numeric(5,2), default=0)
    horas_50 = Column(Numeric(5,2), default=0)
    horas_nocturnas = Column(Numeric(5,2), default=0)
    horas_25 = Column(Numeric(5,2), default=0)
    creado_en = Column(TIMESTAMP)
    modulo_calendario = Column(String(50), nullable=False, default="turnos")
    hora_inicio = Column(Time, nullable=True)
    hora_fin = Column(Time, nullable=True)
    es_cambio_turno = Column('es_cambio_turno', Boolean, default=False, nullable=True)
    subsistencia_invalida = Column(Boolean, nullable=False, default=False)
    __table_args__ = (UniqueConstraint('agente_id', 'anio', 'mes', 'dia', 'modulo_calendario', name='_agente_fecha_modulo_uc'),)
