from sqlalchemy import Column, Integer, ForeignKey, TIMESTAMP
from app.infrastructure.db.database import Base

class CambioTurno(Base):
    __tablename__ = "cambios_turno"
    id = Column(Integer, primary_key=True, index=True)
    solicitante_id = Column(Integer, ForeignKey("agentes.id"))
    receptor_id = Column(Integer, ForeignKey("agentes.id"))
    fecha = Column(TIMESTAMP)
    motivo_id = Column(Integer, ForeignKey("motivos.id"))
    creado_en = Column(TIMESTAMP)
