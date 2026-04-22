from fastapi import APIRouter, Depends, HTTPException

from app.infrastructure.security.jwt import get_current_user


router = APIRouter(
    prefix="/turnos-excel",
    tags=["turnos-excel"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/exportar")
def exportar_turnos_excel():
    # Stub endpoint kept to enforce auth and avoid 404s.
    raise HTTPException(status_code=501, detail="Exportación de turnos a Excel no implementada")

