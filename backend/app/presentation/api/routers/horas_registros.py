from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.domain.schemas.hora import HoraCreate, HoraRead, HoraUpdate
from app.domain.models.hora import Hora
from app.infrastructure.db.database import get_db
from app.infrastructure.security.jwt import get_current_user

router = APIRouter(
    prefix="/horas-registros",
    tags=["Registros de Horas"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/", response_model=list[HoraRead])
def get_horas_registros(
    agente_id: int = None,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Obtener todos los registros de horas o filtrar por agente"""
    query = db.query(Hora)
    if agente_id:
        query = query.filter(Hora.agente_id == agente_id)
    return query.all()


@router.post("/", response_model=HoraRead)
def create_hora_registro(
    hora: HoraCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Crear un nuevo registro de horas trabajadas"""
    new_hora = Hora(**hora.model_dump())
    db.add(new_hora)
    db.commit()
    db.refresh(new_hora)
    return new_hora


@router.get("/{hora_id}", response_model=HoraRead)
def get_hora_registro(
    hora_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Obtener un registro de horas específico por ID"""
    hora = db.query(Hora).filter(Hora.id == hora_id).first()
    if not hora:
        raise HTTPException(status_code=404, detail="Registro de horas no encontrado")
    return hora


@router.put("/{hora_id}", response_model=HoraRead)
def update_hora_registro(
    hora_id: int,
    hora_update: HoraUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Actualizar un registro de horas"""
    hora = db.query(Hora).filter(Hora.id == hora_id).first()
    if not hora:
        raise HTTPException(status_code=404, detail="Registro de horas no encontrado")
    
    update_data = hora_update.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(hora, field, value)
    
    db.commit()
    db.refresh(hora)
    return hora


@router.delete("/{hora_id}")
def delete_hora_registro(
    hora_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Eliminar un registro de horas"""
    hora = db.query(Hora).filter(Hora.id == hora_id).first()
    if not hora:
        raise HTTPException(status_code=404, detail="Registro de horas no encontrado")
    
    db.delete(hora)
    db.commit()
    return {"message": "Registro de horas eliminado correctamente"}
