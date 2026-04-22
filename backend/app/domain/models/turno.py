from sqlalchemy import Column, Integer, String, Time
from app.infrastructure.db.database import Base

class Turno(Base):
    __tablename__ = "turnos"
    id = Column(Integer, primary_key=True, index=True)
    codigo = Column(String(20), nullable=False)
    hora = Column(String(50), nullable=False)
    hora_inicio = Column(Time, nullable=False)
    hora_fin = Column(Time, nullable=False)
    color = Column(String(20), nullable=True)
    nombre = Column(String(50), nullable=True)
    modulo_calendario = Column(String(50), nullable=False, default="turnos")
