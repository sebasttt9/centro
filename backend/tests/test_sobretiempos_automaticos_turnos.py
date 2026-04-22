def _crear_agente(client, auth_headers, nombre: str, legajo: str):
    response = client.post(
        "/agentes/",
        json={
            "nombre": nombre,
            "apellido": "AutoST",
            "legajo": legajo,
            "activo": True,
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def _crear_turno_modulo(
    client,
    auth_headers,
    codigo: str,
    hora_inicio: str,
    hora_fin: str,
    nombre: str,
    modulo_calendario: str,
):
    response = client.post(
        "/turnos/",
        json={
            "codigo": codigo,
            "hora_inicio": hora_inicio,
            "hora_fin": hora_fin,
            "nombre": nombre,
            "color": "#123456",
            "modulo_calendario": modulo_calendario,
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def _crear_turno_turnos(
    client,
    auth_headers,
    codigo: str,
    hora_inicio: str,
    hora_fin: str,
    nombre: str,
):
    return _crear_turno_modulo(
        client,
        auth_headers,
        codigo=codigo,
        hora_inicio=hora_inicio,
        hora_fin=hora_fin,
        nombre=nombre,
        modulo_calendario="turnos",
    )


def _obtener_sobretiempo_dia(client, auth_headers, agente_id: int, anio: int, mes: int, dia: int):
    response = client.get(
        "/horas/mensuales",
        params={"anio": anio, "mes": mes, "modulo_calendario": "sobretiempos"},
        headers=auth_headers,
    )
    assert response.status_code == 200
    rows = response.json()
    for row in rows:
        if row.get("agente_id") == agente_id and row.get("dia") == dia:
            return row
    return None


def _asignar_turno_modulo(
    client,
    auth_headers,
    agente_id: int,
    anio: int,
    mes: int,
    dia: int,
    turno_id: int,
    modulo_calendario: str,
):
    response = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente_id,
            "anio": anio,
            "mes": mes,
            "dia": dia,
            "turno_id": turno_id,
            "modulo_calendario": modulo_calendario,
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    return response.json()


def _asignar_turno_turnos(client, auth_headers, agente_id: int, anio: int, mes: int, dia: int, turno_id: int):
    return _asignar_turno_modulo(
        client,
        auth_headers,
        agente_id=agente_id,
        anio=anio,
        mes=mes,
        dia=dia,
        turno_id=turno_id,
        modulo_calendario="turnos",
    )


def test_turno_t_crea_sobretiempo_automatico(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador T", "AUTO-ST-001")
    turno_t = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="T",
        hora_inicio="14:30:00",
        hora_fin="22:00:00",
        nombre="Turno Tarde",
    )

    respuesta = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 5,
            "dia": 10,
            "turno_id": turno_t["id"],
            "modulo_calendario": "turnos",
        },
        headers=auth_headers,
    )

    assert respuesta.status_code == 200

    sobretiempo = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 10)
    assert sobretiempo is not None
    assert float(sobretiempo.get("horas_100") or 0) == 0.0
    assert float(sobretiempo.get("horas_50") or 0) == 7.5
    assert float(sobretiempo.get("horas_25") or 0) == 0.0
    assert str(sobretiempo.get("hora_inicio") or "").startswith("14:30")
    assert str(sobretiempo.get("hora_fin") or "").startswith("22:00")


def test_turno_n_bulk_y_limpieza_quitan_sobretiempo_automatico(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador N", "AUTO-ST-002")
    turno_n = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="N",
        hora_inicio="22:00:00",
        hora_fin="06:00:00",
        nombre="Turno Noche",
    )

    asignar_bulk = client.post(
        "/horas/bulk-asignar",
        json=[
            {
                "agente_id": agente["id"],
                "anio": 2026,
                "mes": 5,
                "dia": 11,
                "turno_id": turno_n["id"],
                "modulo_calendario": "turnos",
            }
        ],
        headers=auth_headers,
    )
    assert asignar_bulk.status_code == 200

    sobretiempo = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 11)
    assert sobretiempo is not None
    assert float(sobretiempo.get("horas_100") or 0) == 0.0
    assert float(sobretiempo.get("horas_50") or 0) == 0.0
    assert float(sobretiempo.get("horas_25") or 0) == 3.5
    assert str(sobretiempo.get("hora_inicio") or "").startswith("22:00")
    assert str(sobretiempo.get("hora_fin") or "").startswith("06:00")

    limpiar_bulk = client.post(
        "/horas/bulk-asignar",
        json=[
            {
                "agente_id": agente["id"],
                "anio": 2026,
                "mes": 5,
                "dia": 11,
                "turno_id": None,
                "modulo_calendario": "turnos",
            }
        ],
        headers=auth_headers,
    )
    assert limpiar_bulk.status_code == 200

    sobretiempo_limpio = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 11)
    assert sobretiempo_limpio is None


def test_reemplazar_turno_t_por_turno_regular_elimina_sobretiempo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador Cambio", "AUTO-ST-003")
    turno_t = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="T",
        hora_inicio="14:00:00",
        hora_fin="21:30:00",
        nombre="Turno Tarde",
    )
    turno_a = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="A",
        hora_inicio="08:00:00",
        hora_fin="16:00:00",
        nombre="Turno Regular",
    )

    asignar_t = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 5,
            "dia": 12,
            "turno_id": turno_t["id"],
            "modulo_calendario": "turnos",
        },
        headers=auth_headers,
    )
    assert asignar_t.status_code == 200
    assert _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 12) is not None

    asignar_regular = client.post(
        "/horas/asignar",
        json={
            "agente_id": agente["id"],
            "anio": 2026,
            "mes": 5,
            "dia": 12,
            "turno_id": turno_a["id"],
            "modulo_calendario": "turnos",
        },
        headers=auth_headers,
    )
    assert asignar_regular.status_code == 200

    sobretiempo = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 12)
    assert sobretiempo is None


def test_cambio_turno_directo_sincroniza_sobretiempo_t_n(client, auth_headers):
    agente_1 = _crear_agente(client, auth_headers, "Operador Swap 1", "AUTO-ST-004")
    agente_2 = _crear_agente(client, auth_headers, "Operador Swap 2", "AUTO-ST-005")
    turno_t = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="T",
        hora_inicio="14:00:00",
        hora_fin="21:30:00",
        nombre="Turno Tarde",
    )
    turno_a = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="A",
        hora_inicio="08:00:00",
        hora_fin="16:00:00",
        nombre="Turno Regular",
    )

    _asignar_turno_turnos(client, auth_headers, agente_1["id"], 2026, 5, 13, turno_t["id"])
    _asignar_turno_turnos(client, auth_headers, agente_2["id"], 2026, 5, 13, turno_a["id"])

    respuesta = client.post(
        "/cambios-turno/directo",
        json={
            "solicitante_id": agente_1["id"],
            "receptor_id": agente_2["id"],
            "anio": 2026,
            "mes": 5,
            "dia": 13,
            "modulo_calendario": "turnos",
            "tipo_cambio": "operador",
        },
        headers=auth_headers,
    )
    assert respuesta.status_code == 200

    # Después del intercambio, el agente 2 recibe T y debe tener sobretiempo automático.
    sobre_1 = _obtener_sobretiempo_dia(client, auth_headers, agente_1["id"], 2026, 5, 13)
    sobre_2 = _obtener_sobretiempo_dia(client, auth_headers, agente_2["id"], 2026, 5, 13)

    assert sobre_1 is None
    assert sobre_2 is not None
    assert float(sobre_2.get("horas_50") or 0) == 7.5
    assert float(sobre_2.get("horas_25") or 0) == 0.0


def test_aprobacion_solicitud_cambio_turno_sincroniza_sobretiempo(client, auth_headers):
    agente_1 = _crear_agente(client, auth_headers, "Operador Solicitud 1", "AUTO-ST-006")
    agente_2 = _crear_agente(client, auth_headers, "Operador Solicitud 2", "AUTO-ST-007")
    turno_n = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="N",
        hora_inicio="22:00:00",
        hora_fin="06:00:00",
        nombre="Turno Noche",
    )
    turno_a = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="A",
        hora_inicio="08:00:00",
        hora_fin="16:00:00",
        nombre="Turno Regular",
    )

    _asignar_turno_turnos(client, auth_headers, agente_1["id"], 2026, 5, 14, turno_n["id"])
    _asignar_turno_turnos(client, auth_headers, agente_2["id"], 2026, 5, 14, turno_a["id"])

    solicitud = client.post(
        "/solicitudes-motivo/",
        json={
            "tipo": "cambio_turno",
            "agente_id": agente_1["id"],
            "agente_cambio_id": agente_2["id"],
            "anio": 2026,
            "mes": 5,
            "dia": 14,
            "fecha_inicial": "2026-05-14",
            "fecha_final": "2026-05-14",
            "comentario": "validar sync ST",
            "modulo_calendario": "turnos",
        },
        headers=auth_headers,
    )
    assert solicitud.status_code == 200
    solicitud_data = solicitud.json()

    aprobada = client.post(
        f"/solicitudes-motivo/{solicitud_data['id']}/aprobar",
        headers=auth_headers,
    )
    assert aprobada.status_code == 200

    # Tras aprobación se intercambian turnos: agente_2 recibe N y debe reflejar 3.5h al 25%.
    sobre_1 = _obtener_sobretiempo_dia(client, auth_headers, agente_1["id"], 2026, 5, 14)
    sobre_2 = _obtener_sobretiempo_dia(client, auth_headers, agente_2["id"], 2026, 5, 14)

    assert sobre_1 is None
    assert sobre_2 is not None
    assert float(sobre_2.get("horas_50") or 0) == 0.0
    assert float(sobre_2.get("horas_25") or 0) == 3.5


def test_turno_con_t_en_cualquier_posicion_desde_modulo_secundario_crea_sobretiempo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador Contiene T", "AUTO-ST-009")
    turno_bitacora = _crear_turno_modulo(
        client,
        auth_headers,
        codigo="XT",
        hora_inicio="14:30:00",
        hora_fin="22:00:00",
        nombre="Bitácora XT",
        modulo_calendario="bitacora",
    )

    _asignar_turno_modulo(
        client,
        auth_headers,
        agente_id=agente["id"],
        anio=2026,
        mes=5,
        dia=16,
        turno_id=turno_bitacora["id"],
        modulo_calendario="bitacora",
    )

    sobretiempo = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 16)
    assert sobretiempo is not None
    assert float(sobretiempo.get("horas_100") or 0) == 0.0
    assert float(sobretiempo.get("horas_50") or 0) == 7.5
    assert float(sobretiempo.get("horas_25") or 0) == 0.0
    assert str(sobretiempo.get("hora_inicio") or "").startswith("14:30")
    assert str(sobretiempo.get("hora_fin") or "").startswith("22:00")


def test_turno_con_n_en_cualquier_posicion_desde_modulo_secundario_crea_sobretiempo(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador Contiene N", "AUTO-ST-010")
    turno_servicios = _crear_turno_modulo(
        client,
        auth_headers,
        codigo="AN",
        hora_inicio="22:00:00",
        hora_fin="06:00:00",
        nombre="Servicio AN",
        modulo_calendario="servicios_en_linea",
    )

    _asignar_turno_modulo(
        client,
        auth_headers,
        agente_id=agente["id"],
        anio=2026,
        mes=5,
        dia=17,
        turno_id=turno_servicios["id"],
        modulo_calendario="servicios_en_linea",
    )

    sobretiempo = _obtener_sobretiempo_dia(client, auth_headers, agente["id"], 2026, 5, 17)
    assert sobretiempo is not None
    assert float(sobretiempo.get("horas_100") or 0) == 0.0
    assert float(sobretiempo.get("horas_50") or 0) == 0.0
    assert float(sobretiempo.get("horas_25") or 0) == 3.5
    assert str(sobretiempo.get("hora_inicio") or "").startswith("22:00")
    assert str(sobretiempo.get("hora_fin") or "").startswith("06:00")


def test_consolidado_muestra_sobretiempo_sintetico_si_falta_registro_explicito(client, auth_headers):
    agente = _crear_agente(client, auth_headers, "Operador Legacy", "AUTO-ST-008")
    turno_t = _crear_turno_turnos(
        client,
        auth_headers,
        codigo="T",
        hora_inicio="14:30:00",
        hora_fin="22:00:00",
        nombre="Turno Tarde",
    )

    _asignar_turno_turnos(client, auth_headers, agente["id"], 2026, 5, 15, turno_t["id"])

    # Simula datos históricos donde existe turno T pero no fila física en módulo sobretiempos.
    limpiar_sobre = client.post(
        "/horas/bulk-asignar",
        json=[
            {
                "agente_id": agente["id"],
                "anio": 2026,
                "mes": 5,
                "dia": 15,
                "turno_id": None,
                "modulo_calendario": "sobretiempos",
            }
        ],
        headers=auth_headers,
    )
    assert limpiar_sobre.status_code == 200

    consolidado = client.get(
        "/horas/mensuales-consolidado",
        params={"anio": 2026, "mes": 5},
        headers=auth_headers,
    )
    assert consolidado.status_code == 200
    horas_por_modulo = consolidado.json().get("horas_por_modulo") or {}
    sobretiempos = horas_por_modulo.get("sobretiempos") or []
    registro = next(
        (
            row for row in sobretiempos
            if row.get("agente_id") == agente["id"] and row.get("dia") == 15
        ),
        None,
    )

    assert registro is not None
    assert float(registro.get("horas_100") or 0) == 0.0
    assert float(registro.get("horas_50") or 0) == 7.5
    assert float(registro.get("horas_25") or 0) == 0.0
