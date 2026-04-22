def test_usuarios_create_and_get(client, auth_headers):
    create_payload = {
        "username": "usuario1",
        "password": "secreto123",
        "nombre": "Juan",
        "apellido": "Perez",
        "rol_id": 1,
        "activo": True,
    }
    res_create = client.post("/usuarios/", json=create_payload, headers=auth_headers)
    assert res_create.status_code == 200
    usuario = res_create.json()
    assert usuario["nombre"] == "Juan"
    assert usuario["apellido"] == "Perez"

    res_get = client.get(f"/usuarios/{usuario['id']}", headers=auth_headers)
    assert res_get.status_code == 200


def test_agentes_and_turnos_crud(client, auth_headers):
    agente_payload = {
        "nombre": "Operador",
        "apellido": "Uno",
        "legajo": "OP001",
        "activo": True,
    }
    r_ag = client.post("/agentes/", json=agente_payload, headers=auth_headers)
    assert r_ag.status_code == 200

    turno_payload = {
        "codigo": "A",
        "hora": "08:00:00",
        "hora_inicio": "08:00:00",
        "hora_fin": "16:00:00",
        "nombre": "Turno A",
        "color": "#cccccc",
    }
    r_t = client.post("/turnos/", json=turno_payload, headers=auth_headers)
    assert r_t.status_code == 200
