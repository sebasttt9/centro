def test_login_ok_and_me(client, auth_headers):
    res = client.get("/auth/me", headers=auth_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["username"] == "admin"


def test_protected_endpoint_requires_token(client):
    res = client.get("/agentes/")
    assert res.status_code == 401
