def test_aprobar_cambio_turno_intercambia_ambos(client, auth_headers):
    agente1 = client.post("/agentes/", json={"nombre": "A1", "apellido": "X", "legajo": "L1", "activo": True}, headers=auth_headers).json()
    agente2 = client.post("/agentes/", json={"nombre": "A2", "apellido": "Y", "legajo": "L2", "activo": True}, headers=auth_headers).json()

    turno1 = client.post("/turnos/", json={"codigo": "T1", "hora": "08:00:00", "hora_inicio": "08:00:00", "hora_fin": "16:00:00", "nombre": "T1", "color": "#111"}, headers=auth_headers).json()
    turno2 = client.post("/turnos/", json={"codigo": "T2", "hora": "08:00:00", "hora_inicio": "16:00:00", "hora_fin": "00:00:00", "nombre": "T2", "color": "#222"}, headers=auth_headers).json()

    client.post("/horas/asignar", json={"agente_id": agente1["id"], "anio": 2026, "mes": 3, "dia": 10, "turno_id": turno1["id"]}, headers=auth_headers)
    client.post("/horas/asignar", json={"agente_id": agente2["id"], "anio": 2026, "mes": 3, "dia": 10, "turno_id": turno2["id"]}, headers=auth_headers)

    solicitud_payload = {
        "tipo": "cambio_turno",
        "agente_id": agente1["id"],
        "agente_cambio_id": agente2["id"],
        "anio": 2026,
        "mes": 3,
        "dia": 10,
        "fecha_inicial": "2026-03-10",
        "fecha_final": "2026-03-10",
        "comentario": "test",
    }
    solicitud = client.post("/solicitudes-motivo/", json=solicitud_payload, headers=auth_headers).json()

    r_ap = client.post(f"/solicitudes-motivo/{solicitud['id']}/aprobar", headers=auth_headers)
    assert r_ap.status_code == 200

    r_horas = client.get("/horas/mensuales", params={"anio": 2026, "mes": 3}, headers=auth_headers)
    assert r_horas.status_code == 200
    rows = r_horas.json()

    a1 = next(x for x in rows if x["agente_id"] == agente1["id"] and x["dia"] == 10)
    a2 = next(x for x in rows if x["agente_id"] == agente2["id"] and x["dia"] == 10)

    assert a1["turno_id"] == turno2["id"]
    assert a2["turno_id"] == turno1["id"]
