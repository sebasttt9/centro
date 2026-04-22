from sqlalchemy import Column, Integer, String, Boolean, TIMESTAMP
from app.infrastructure.db.database import Base

class Agente(Base):
    __tablename__ = "agentes"
    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)
    apellido = Column(String(100), nullable=False)  
    legajo = Column(String(50), nullable=False)  
    calendarios_habilitados = Column(String(255), nullable=False, default="turnos")
    activo = Column(Boolean, default=True)
    creado_en = Column(TIMESTAMP)
