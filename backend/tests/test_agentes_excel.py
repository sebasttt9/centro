from io import BytesIO

from openpyxl import Workbook

from app.domain.models.agente import Agente


def test_descargar_plantilla_excel_agentes(client, auth_headers):
    response = client.get("/agentes/excel/plantilla", headers=auth_headers)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )


def test_importar_agentes_excel_crea_y_actualiza(client, auth_headers, db_session):
    existente = Agente(
        nombre="Ana",
        apellido="López",
        legajo="OP100",
        activo=True,
        calendarios_habilitados="turnos,sobretiempos",
    )
    db_session.add(existente)
    db_session.commit()

    wb = Workbook()
    ws = wb.active
    ws.title = "Operadores"
    ws.append(["nombre", "apellido", "legajo", "activo", "calendarios_habilitados"])
    ws.append(["Ana", "López", "OP100", "NO", "turnos; supervisores"])
    ws.append(["Luis", "Pérez", "OP200", "SI", "turnos"])

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    response = client.post(
        "/agentes/excel/importar",
        headers=auth_headers,
        files={"file": ("operadores.xlsx", buffer.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["creados"] == 1
    assert payload["actualizados"] == 1

    actualizado = db_session.query(Agente).filter(Agente.legajo == "OP100").first()
    creado = db_session.query(Agente).filter(Agente.legajo == "OP200").first()

    assert actualizado is not None
    assert actualizado.activo is False
    assert creado is not None
    assert creado.nombre == "Luis"