# Continuidad del proyecto: versiones y protocolos de seguridad

> Documento operativo para continuar el desarrollo y despliegue de `centro` con trazabilidad de versiones y hardening de seguridad.
> Fecha: 2026-04-22

> Nota adicional Agregar la nueva base de datos y migrar correctamente la instancia.
## 1) Objetivo

Este archivo centraliza:

1. **Versiones actuales** (backend y frontend).
2. **Protocolos de seguridad implementados** en aplicación e infraestructura.
3. **Checklist de continuidad** para próximos cambios sin perder controles de seguridad.

---

## 2) Matriz de versiones

## 2.1 Backend (Python / FastAPI)

Fuente: `backend/requirements.txt`

| Componente       | Versión |
| ---------------- | ------: |
| fastapi          | 0.129.0 |
| uvicorn          |  0.30.6 |
| sqlalchemy       |  2.0.34 |
| pandas           |   3.0.0 |
| openpyxl         |   3.1.5 |
| PyJWT            |  2.12.1 |
| passlib[bcrypt]  |   1.7.4 |
| python-multipart |  0.0.22 |
| python-dotenv    |   1.0.1 |
| pymysql          |   1.1.1 |
| pytest           |   8.3.2 |
| httpx            |  0.27.2 |
| redis            |   5.0.8 |

## 2.2 Frontend (Angular)

Fuente: `frontend/package.json`

### App metadata

- Nombre: `centro-frontend`
- Versión de app: `1.0.0`

### Dependencias principales

| Componente                        | Versión declarada |
| --------------------------------- | ----------------: |
| @angular/animations               |           ^21.2.4 |
| @angular/common                   |           ^21.2.4 |
| @angular/compiler                 |           ^21.2.4 |
| @angular/core                     |           ^21.2.4 |
| @angular/forms                    |           ^21.2.4 |
| @angular/platform-browser         |           ^21.2.4 |
| @angular/platform-browser-dynamic |           ^21.2.4 |
| @angular/router                   |           ^21.2.4 |
| rxjs                              |            ^7.8.0 |
| zone.js                           |           ^0.15.1 |
| xlsx                              |           ^0.18.5 |
| jspdf                             |            ^4.2.1 |
| jspdf-autotable                   |            ^5.0.7 |
| file-saver                        |            ^2.0.5 |

### Tooling (dev)

| Componente                    | Versión declarada |
| ----------------------------- | ----------------: |
| @angular/cli                  |           ^21.2.2 |
| @angular-devkit/build-angular |           ^21.2.2 |
| @angular/compiler-cli         |           ^21.2.4 |
| typescript                    |            ^5.9.3 |
| karma                         |            ~6.4.0 |
| jasmine-core                  |            ~4.6.0 |

### Nota de versionado

- Backend está con **pin exacto** (`==`) en `requirements.txt`.
- Frontend usa **rangos semver** (`^` y `~`) en `package.json`.

---

## 3) Protocolos y controles de seguridad implementados

## 3.1 Autenticación y autorización

Fuentes: `backend/app/infrastructure/security/jwt.py`, `backend/app/presentation/api/routers/auth.py`

- Autenticación por **JWT Bearer**.
- Algoritmo JWT: **HS256** (`settings.JWT_ALGORITHM`).
- Expiración token: `JWT_EXPIRE_MINUTES` (default 24h).
- Verificación de usuario activo para acceso (`Usuario.activo == True`).
- Control de autorización por rol ADMIN (`require_admin_user`).

## 3.2 Protección de credenciales

Fuente: `backend/app/infrastructure/security/jwt.py`

- Hash de contraseña con **bcrypt** vía `passlib`.
- `JWT_SECRET` obligatorio y validado con longitud mínima (>= 32).

## 3.3 CSRF (double submit cookie)

Fuentes: `backend/app/main.py`, `backend/app/presentation/api/routers/auth.py`, `frontend/src/app/core/interceptors/jwt.interceptor.ts`

- Middleware CSRF activo para métodos mutables (POST/PUT/PATCH/DELETE) cuando corresponde.
- Cookie CSRF (`csrf_token`) + header (`X-CSRF-Token`).
- Excepción explícita para `/auth/login`.
- Frontend envía automáticamente el header CSRF en requests API mutables.

## 3.4 Cookies de sesión seguras

Fuentes: `backend/app/settings.py`, `backend/app/presentation/api/routers/auth.py`

- Cookie `access_token` configurable con:
  - `HttpOnly` (`SESSION_COOKIE_HTTPONLY`)
  - `Secure` (`SESSION_COOKIE_SECURE`)
  - `SameSite` (`SESSION_COOKIE_SAMESITE`)
- Cookie CSRF con `Secure` independiente (`CSRF_COOKIE_SECURE`).

## 3.5 Cabeceras de seguridad HTTP

Fuente: `backend/app/main.py` (`SecurityHeadersMiddleware`)

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options` (configurable)
- `Referrer-Policy` (configurable)
- `Permissions-Policy` (configurable)
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Content-Security-Policy` (configurable)
- `Strict-Transport-Security` (cuando HTTPS + `HSTS_ENABLED=true`)

## 3.6 CORS y host trust

Fuentes: `backend/app/main.py`, `backend/app/settings.py`

- CORS con lista explícita de orígenes (`CORS_ALLOW_ORIGINS`) y credenciales habilitadas.
- Bloqueo de uso de `*` con credenciales (validación en settings).
- `TrustedHostMiddleware` con `ALLOWED_HOSTS`.

## 3.7 Protección anti brute-force y rate limiting

Fuente: `backend/app/infrastructure/security/rate_limiter.py`

- Límite por IP en login: **10 requests / 60s**.
- Bloqueo por fallos: **5 intentos fallidos** en ventana de 15 min.
- Duración de bloqueo: **15 min**.
- Soporte Redis (distribuido) o fallback in-memory.

## 3.8 Auditoría de eventos de seguridad

Fuentes: `backend/app/infrastructure/security/audit.py`, `backend/app/presentation/api/routers/auth.py`

- Registro de eventos (login exitoso, fallido, logout).
- Persistencia en tabla de auditoría.

## 3.9 Transporte seguro (capa perimetral / reverse proxy)

Fuentes: `backend/deploy/nginx-secure.conf.example`, `backend/deploy/traefik-dynamic-secure.example.yml`, `backend/deploy/Caddyfile.windows.example`

- Redirección HTTP -> HTTPS en plantillas.
- TLS recomendado (Nginx ejemplo): `TLSv1.2 TLSv1.3`.
- Reenvío de cabeceras proxy (`X-Forwarded-Proto`, `X-Forwarded-For`, `X-Real-IP`).
- HSTS en capa de proxy y/o app.

## 3.10 Hardening operativo adicional

Fuente: `backend/deploy/fail2ban-jail.local.example`

- Integración con **Fail2ban** para mitigar abuso en login/HTTP auth/bots.

---

## 4) Variables críticas para continuidad

Fuente base: `backend/.env.example`

## 4.1 Obligatorias

- `DATABASE_URL`
- `JWT_SECRET`

## 4.2 Seguridad de aplicación

- `APP_ENV`
- `CORS_ALLOW_ORIGINS`
- `ALLOWED_HOSTS`
- `SESSION_COOKIE_HTTPONLY`
- `SESSION_COOKIE_SECURE`
- `SESSION_COOKIE_SAMESITE`
- `CSRF_ENABLED`
- `CSRF_COOKIE_NAME`
- `CSRF_HEADER_NAME`
- `CSRF_COOKIE_SECURE`
- `SECURITY_HEADERS_ENABLED`
- `CONTENT_SECURITY_POLICY`
- `HSTS_ENABLED`
- `HSTS_VALUE`

## 4.3 Seguridad de infraestructura

- `TRUST_PROXY_HEADERS`
- `TRUSTED_PROXY_IPS`
- `RATE_LIMIT_REDIS_URL`
- `RATE_LIMIT_REDIS_PREFIX`
- `RATE_LIMIT_DISABLED` (solo local/test)

## 4.4 Correo seguro

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USERNAME`
- `SMTP_PASSWORD` o `SMTP_PASSWORD_FILE`
- `SMTP_FROM_EMAIL`
- `SMTP_USE_TLS`
- `SMTP_USE_SSL`

---

## 5) Checklist para continuar el proyecto sin degradar seguridad

## 5.1 Antes de subir cambios

- [ ] Revisar que no se relajen validaciones de `settings.py`.
- [ ] Confirmar que endpoints mutables mantengan CSRF cuando usan cookies.
- [ ] Mantener `JWT_SECRET` fuera del repositorio.
- [ ] Validar que `CORS_ALLOW_ORIGINS` no use wildcard con credenciales.
- [ ] Si hay proxy, confirmar `TRUSTED_PROXY_IPS` correcto.

## 5.2 Antes de despliegue a producción

- [ ] `APP_ENV=production`.
- [ ] `SESSION_COOKIE_SECURE=true`, `CSRF_COOKIE_SECURE=true`.
- [ ] `HSTS_ENABLED=true`.
- [ ] `CSRF_ENABLED=true`.
- [ ] `ENABLE_RESET_OPERATIVO=false`.
- [ ] Revisar/actualizar CSP según recursos reales frontend.
- [ ] Activar rate limiting distribuido con Redis si hay múltiples instancias.
- [ ] Habilitar monitoreo de auditoría y fail2ban en perímetro.

## 5.3 Política de actualización de versiones

- Backend: actualizar librerías críticas de seguridad en ciclos cortos (JWT, passlib/bcrypt, FastAPI, SQLAlchemy).
- Frontend: consolidar lockfile y actualizar Angular CLI/core de forma coordinada.
- Ejecutar pruebas backend (`pytest`) y build frontend (`ng build`) en cada actualización.

---

## 6) Referencias internas del proyecto

- `backend/requirements.txt`
- `frontend/package.json`
- `backend/app/settings.py`
- `backend/app/main.py`
- `backend/app/infrastructure/security/jwt.py`
- `backend/app/infrastructure/security/rate_limiter.py`
- `backend/app/presentation/api/routers/auth.py`
- `frontend/src/app/core/interceptors/jwt.interceptor.ts`
- `backend/.env.example`
- `backend/deploy/*.example*`

---

## 7) Nota de mantenimiento

Cuando se agregue un nuevo protocolo (ej. mTLS, rotación automática de claves JWT, SSO/OIDC, WAF), actualizar este archivo en la misma PR para mantener trazabilidad técnica y operativa.
