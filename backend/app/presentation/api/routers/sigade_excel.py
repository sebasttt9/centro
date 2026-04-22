from fastapi import APIRouter, Body, Depends, HTTPException

from app.infrastructure.security.jwt import get_current_user


router = APIRouter(
    prefix="/sigade-excel",
    tags=["sigade-excel"],
    dependencies=[Depends(get_current_user)],
)


@router.post("/generar")
def generar_sigade_excel(payload: dict = Body(default_factory=dict)):
    # Stub endpoint kept to enforce auth and avoid 404s.
    raise HTTPException(status_code=501, detail="Generación de SIGADE Excel no implementada")

