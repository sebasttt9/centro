from sqlalchemy import Column, Integer, String, Text, TIMESTAMP, text

from app.infrastructure.db.database import Base


class HistorialCorreo(Base):
    __tablename__ = "historial_correos"

    id = Column(Integer, primary_key=True, index=True)
    usuario_id = Column(Integer, nullable=True, index=True)
    modulo_calendario = Column(String(50), nullable=True, index=True)
    asunto = Column(String(180), nullable=False)
    destinatarios = Column(Text, nullable=False)
    estado = Column(String(20), nullable=False, index=True)
    detalle_error = Column(Text, nullable=True)
    creado_en = Column(TIMESTAMP, nullable=False, server_default=text("CURRENT_TIMESTAMP"))
