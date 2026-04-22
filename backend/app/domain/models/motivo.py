from sqlalchemy import Column, Integer, String, Text
from app.infrastructure.db.database import Base

class Motivo(Base):
    __tablename__ = "motivos"
    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)
    descripcion = Column(Text)
