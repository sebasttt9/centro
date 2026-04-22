from app.infrastructure.db.database import engine, Base
import app.infrastructure.db.models  # noqa: F401

def init_db():
    Base.metadata.create_all(bind=engine)
