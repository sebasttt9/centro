import pandas as pd
from sqlalchemy import create_engine
from app.settings import settings
from app.domain.models import Agente, Turno, Motivo, HorasMensuales, ResumenMotivo, AcumuladoAnual
from app.infrastructure.db.database import SessionLocal

# Configuración
EXCEL_PATH = "ANUAL 2026.xlsx"
engine = create_engine(settings.DB_URL)
session = SessionLocal()

# 1. Cargar agentes y turnos
# 2. Cargar motivos
# 3. Cargar horas_mensuales y resumen_motivo
# 4. Calcular y cargar acumulado_anual
# (Implementar lógica de mapeo según estructura exacta del Excel)

# Ejemplo de lectura de hoja mensual:
def importar_hoja_mensual(nombre_hoja):
    df = pd.read_excel(EXCEL_PATH, sheet_name=nombre_hoja)
    # Procesar agentes, turnos, motivos, horas...
    # Insertar en la base de datos
    pass

# Procesar todas las hojas mensuales y anual
def migrar_excel():
    hojas = ["NOVIEMBRE 2026", "DICIEMBRE 2025"]
    for hoja in hojas:
        importar_hoja_mensual(hoja)
    # Procesar hoja anual
    # ...

if __name__ == "__main__":
    migrar_excel()
    print("Migración completada.")
