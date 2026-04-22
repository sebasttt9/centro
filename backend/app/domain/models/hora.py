from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Text
from sqlalchemy.orm import relationship
from datetime import datetime
from app.infrastructure.db.database import Base


class Hora(Base):
    __tablename__ = "horas"

    id = Column(Integer, primary_key=True)
    agente_id = Column(Integer, ForeignKey("agentes.id"), nullable=False)
    fecha = Column(DateTime, nullable=False, default=datetime.utcnow)
    horas_trabajadas = Column(Float, nullable=False)
    tipo_hora = Column(String(50), nullable=False, default="normal")  # normal, extra, festivo, etc
    descripcion = Column(Text, nullable=True)
    creado_en = Column(DateTime, nullable=False, default=datetime.utcnow)
    actualizado_en = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    agente = relationship("Agente", backref="horas")

    def __repr__(self):
        return f"<Hora(id={self.id}, agente_id={self.agente_id}, fecha={self.fecha}, horas={self.horas_trabajadas})>"
