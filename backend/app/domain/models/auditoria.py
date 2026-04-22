from sqlalchemy import Column, Integer, ForeignKey, String, Text, TIMESTAMP
from app.infrastructure.db.database import Base

class Auditoria(Base):
    __tablename__ = "auditoria"
    id = Column(Integer, primary_key=True, index=True)
    usuario_id = Column(Integer, ForeignKey("usuarios.id"))
    accion = Column(String(100), nullable=False)
    descripcion = Column(Text)
    fecha = Column(TIMESTAMP)
