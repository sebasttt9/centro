import pytest


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/acumulado-anual/"),
        ("get", "/auditoria/"),
        ("get", "/cambios-turno/"),
        ("get", "/motivos/"),
        ("get", "/resumen-motivo/"),
        ("get", "/roles/"),
        ("get", "/turnos-excel/exportar"),
        ("post", "/importacion/acumulado-anual"),
        ("post", "/sigade-excel/generar"),
    ],
)
def test_critical_routers_require_auth(client, method, path):
    caller = getattr(client, method)
    response = caller(path)
    assert response.status_code in {401, 403}
