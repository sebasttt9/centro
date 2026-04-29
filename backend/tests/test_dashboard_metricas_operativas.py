from datetime import time

from app.domain.models.agente import Agente
from app.domain.models.horas_mensuales import HorasMensuales
from app.domain.models.turno import Turno


def test_dashboard_metricas_operativas_consolida_horas_y_subsistencias(client, auth_headers, db_session):
    agente = Agente(nombre="Maria", apellido="Operadora", legajo="OP100", activo=True)
    db_session.add(agente)
    db_session.flush()

    turno = Turno(
        codigo="T",
        hora="08:00:00",
        hora_inicio=time(8, 0, 0),
        hora_fin=time(16, 0, 0),
        nombre="Turno Tarde",
        color="#2563eb",
        modulo_calendario="turnos",
    )
    db_session.add(turno)
    db_session.flush()

    db_session.add_all(
        [
            HorasMensuales(
                agente_id=agente.id,
                anio=2026,
                mes=4,
                dia=1,
                turno_id=turno.id,
                motivo_id=None,
                modulo_calendario="turnos",
                subsistencia_invalida=False,
                horas_extras=1.00,
                horas_suplementarias=0.50,
                horas_100=1.50,
                horas_50=0.50,
                horas_nocturnas=1.00,
                horas_25=0.25,
            ),
            HorasMensuales(
                agente_id=agente.id,
                anio=2026,
                mes=4,
                dia=2,
                turno_id=turno.id,
                motivo_id=None,
                modulo_calendario="turnos",
                subsistencia_invalida=True,
                horas_extras=2.00,
                horas_suplementarias=1.00,
                horas_100=0.50,
                horas_50=1.00,
                horas_nocturnas=0.50,
                horas_25=0.75,
            ),
        ]
    )
    db_session.commit()

    response = client.get("/dashboard/metricas-operativas", params={"anio": 2026, "mes": 4}, headers=auth_headers)
    assert response.status_code == 200

    payload = response.json()
    assert payload["anio"] == 2026
    assert payload["mes"] == 4
    assert len(payload["filas"]) == 1

    fila = payload["filas"][0]
    assert fila["agente_id"] == agente.id
    assert fila["nombre"] == "Maria Operadora"
    assert fila["total_horas_extras"] == 3.0
    assert fila["total_horas_suplementarias"] == 1.5
    assert fila["total_horas_100"] == 2.0
    assert fila["total_horas_50"] == 1.5
    assert fila["total_horas_nocturnas"] == 1.5
    assert fila["total_horas_25"] == 1.0
    assert fila["total_sobretiempos_mes"] == 4.5
    assert fila["dias_trabajados"] == 2
    assert fila["dias_cobrados_subsistencias"] == 1
    assert fila["total_subsistencias_dolares"] == 4.0

    totales = payload["totales"]
    assert totales["total_horas_extras"] == 3.0
    assert totales["total_horas_suplementarias"] == 1.5
    assert totales["total_horas_100"] == 2.0
    assert totales["total_horas_50"] == 1.5
    assert totales["total_horas_nocturnas"] == 1.5
    assert totales["total_horas_25"] == 1.0
    assert totales["total_sobretiempos_mes"] == 4.5
    assert totales["total_dias_trabajados"] == 2
    assert totales["total_dias_cobrados_subsistencias"] == 1
    assert totales["total_subsistencias_dolares"] == 4.0