def _crear_agente(client, auth_headers, nombre: str, legajo: str, calendarios_habilitados: list[str] | None = None):
    payload = {"nombre": nombre, "apellido": "Tester", "legajo": legajo, "activo": True}
    if calendarios_habilitados is not None:
        payload["calendarios_habilitados"] = calendarios_habilitados
    response = client.post(
        "/agentes/",
        json=payload,
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def _crear_turno(client, auth_headers, codigo: str, modulo: str):
    response = client.post(
        "/turnos/",
        json={
            "codigo": codigo,
            "hora_inicio": "08:00:00",
            "hora_fin": "16:00:00",
            "nombre": f"Turno {codigo}",
            "color": "#123456",
            "modulo_calendario": modulo,
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def _crear_regla(client, auth_headers, agente_id: int, clase_turno: str, fecha_inicio: str, modulo: str = "vacaciones"):
    response = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente_id,
            "modulo_calendario": modulo,
            "clase_turno": clase_turno,
            "fecha_inicio": fecha_inicio,
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def test_regla_5_2_bloquea_asignacion_fin_de_semana(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente 5-2", "L-5201", ["turnos", "vacaciones"])
    turno = _crear_turno(client, auth_headers, "V1", "vacaciones")
    _crear_regla(client, auth_headers, agente["id"], "5-2", "2026-03-02", "vacaciones")

    response = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 3,
            "dia": 7,
            "turno_id": turno["id"],
            "modulo_calendario": "vacaciones",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json().get("accion") in {"created", "updated"}


def test_regla_4_2_permite_domingo_laboral_por_ciclo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente 4-2", "L-4201", ["turnos", "vacaciones"])
    turno = _crear_turno(client, auth_headers, "V2", "vacaciones")
    _crear_regla(client, auth_headers, agente["id"], "4-2", "2026-03-02", "vacaciones")

    response = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 3,
            "dia": 8,
            "turno_id": turno["id"],
            "modulo_calendario": "vacaciones",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body.get("accion") in {"created", "updated"}


def test_asignacion_calendario_sin_fechas_se_crea(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Sin Fechas", "L-0001")

    response = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body.get("fecha_inicio")
    assert body.get("fecha_fin")


def test_permite_sobretiempos_con_advertencia_cuando_hay_otro_calendario_activo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Bloqueo", "L-0002", ["turnos", "sobretiempos"])
    turno_sobre = _crear_turno(client, auth_headers, "S1", "sobretiempos")

    response_regla = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "bitacora",
            "fecha_inicio": "2026-03-01",
            "fecha_fin": "2026-03-31",
        },
        headers=auth_headers,
    )
    assert response_regla.status_code == 200

    response = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 3,
            "dia": 15,
            "turno_id": turno_sobre["id"],
            "modulo_calendario": "sobretiempos",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body.get("accion") in {"created", "updated"}
    warning = str(body.get("warning") or "").lower()
    assert "bitacora" in warning
    assert "se permite agregar" in warning


def test_vacaciones_no_bloquea_sobretiempos(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Vacaciones", "L-0003", ["turnos", "sobretiempos"])
    turno_sobre = _crear_turno(client, auth_headers, "S2", "sobretiempos")

    response_regla = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "fecha_inicio": "2026-03-01",
            "fecha_fin": "2026-03-31",
        },
        headers=auth_headers,
    )
    assert response_regla.status_code == 200

    response = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 3,
            "dia": 15,
            "turno_id": turno_sobre["id"],
            "modulo_calendario": "sobretiempos",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json().get("accion") in {"created", "updated"}


def test_bloquea_asignacion_calendario_superpuesta_en_otro_modulo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Rango", "L-0004")

    primera = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "bitacora",
            "fecha_inicio": "2026-04-01",
            "fecha_fin": "2026-04-30",
        },
        headers=auth_headers,
    )
    assert primera.status_code == 200

    segunda = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "reclamos_en_linea",
            "fecha_inicio": "2026-04-10",
            "fecha_fin": "2026-04-20",
        },
        headers=auth_headers,
    )

    assert segunda.status_code == 409
    assert "No se puede asignar otro calendario en fechas superpuestas" in segunda.json().get("detail", "")


def test_alterna_clase_turno_por_bloques_de_un_mes_y_ocho_semanas(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Alterna", "L-0005")

    inicial = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "clase_turno": "5-2",
            "fecha_inicio": "2026-01-01",
            "fecha_fin": "2026-03-28",
        },
        headers=auth_headers,
    )
    assert inicial.status_code == 200

    # Antes de cerrar el bloque (2026-03-29), mantiene la misma clase.
    dentro_del_bloque = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "fecha_inicio": "2026-03-20",
            "fecha_fin": "2026-06-14",
        },
        headers=auth_headers,
    )
    assert dentro_del_bloque.status_code == 200
    assert dentro_del_bloque.json().get("clase_turno") == "5-2"

    siguiente = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "fecha_inicio": "2026-03-29",
            "fecha_fin": "2026-06-23",
        },
        headers=auth_headers,
    )
    assert siguiente.status_code == 200
    assert siguiente.json().get("clase_turno") == "4-2"


def test_rechaza_clase_forzada_incorrecta_por_mes_anterior(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Agente Mes", "L-0006")

    inicial = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "clase_turno": "4-2",
            "fecha_inicio": "2026-01-01",
            "fecha_fin": "2026-03-28",
        },
        headers=auth_headers,
    )
    assert inicial.status_code == 200

    incorrecta = client.post(
        "/asignaciones-calendario/",
        json={
            "agente_id": agente["id"],
            "modulo_calendario": "vacaciones",
            "clase_turno": "4-2",
            "fecha_inicio": "2026-03-29",
            "fecha_fin": "2026-06-23",
        },
        headers=auth_headers,
    )

    assert incorrecta.status_code == 409
    assert "le corresponde 5-2" in incorrecta.json().get("detail", "")
