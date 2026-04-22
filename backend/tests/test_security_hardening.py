from app.settings import settings
from app.infrastructure.security.rate_limiter import reset_rate_limit_state


def test_csrf_blocks_cookie_authenticated_logout_without_header(client, auth_headers):
    original = settings.CSRF_ENABLED
    settings.CSRF_ENABLED = True
    try:
        login = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        assert login.status_code == 200

        response = client.post("/auth/logout")
        assert response.status_code == 403
        assert "csrf" in response.json().get("detail", "").lower()
    finally:
        settings.CSRF_ENABLED = original


def test_csrf_allows_logout_with_valid_header_and_clears_cookie(client, auth_headers):
    original = settings.CSRF_ENABLED
    settings.CSRF_ENABLED = True
    try:
        login = client.post("/auth/login", json={"username": "admin", "password": "admin123"})
        assert login.status_code == 200

        csrf_token = client.cookies.get(settings.CSRF_COOKIE_NAME)
        assert csrf_token

        response = client.post(
            "/auth/logout",
            headers={settings.CSRF_HEADER_NAME: csrf_token},
        )
        assert response.status_code == 200
        assert response.json().get("ok") is True
        assert client.cookies.get("access_token") is None
    finally:
        settings.CSRF_ENABLED = original


def test_csrf_does_not_block_bearer_authenticated_logout(client, auth_headers):
    original = settings.CSRF_ENABLED
    settings.CSRF_ENABLED = True
    try:
        response = client.post("/auth/logout", headers=auth_headers)
        assert response.status_code == 200
        assert response.json().get("ok") is True
    finally:
        settings.CSRF_ENABLED = original


def test_rate_limit_is_enforced_when_enabled(client, auth_headers, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_DISABLED", "false")
    reset_rate_limit_state()

    statuses = []
    for _ in range(7):
        response = client.post("/auth/login", json={"username": "admin", "password": "bad-password"})
        statuses.append(response.status_code)
        if response.status_code == 429:
            break

    assert 429 in statuses
