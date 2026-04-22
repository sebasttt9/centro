from sqlalchemy import Boolean, Column, Integer, String, TIMESTAMP, text

from app.infrastructure.db.database import Base


class DestinatarioCorreo(Base):
    __tablename__ = "destinatarios_correo"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(180), nullable=False, unique=True, index=True)
    nombre = Column(String(120), nullable=True)
    activo = Column(Boolean, nullable=False, default=True)
    creado_en = Column(TIMESTAMP, nullable=False, server_default=text("CURRENT_TIMESTAMP"))
