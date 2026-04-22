from sqlalchemy import Boolean, Column, Integer, String, Time
from app.infrastructure.db.database import Base


class FranjaHoraria(Base):
    __tablename__ = "franjas_horarias"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(80), nullable=False)
    hora_inicio = Column(Time, nullable=False)
    hora_fin = Column(Time, nullable=False)
    orden = Column(Integer, nullable=False, default=0)
    activo = Column(Boolean, nullable=False, default=True)
