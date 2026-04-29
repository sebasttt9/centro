# Estructura de proyecto

> Documento de referencia del monorepo `centro`.
> Última actualización: 2026-04-22.

## 1) Vista general

Este proyecto está organizado como **monorepo** con dos aplicaciones principales:

- `backend/`: API REST en **FastAPI** + SQLAlchemy.
- `frontend/`: SPA en **Angular** (lazy loading por módulos).

Además incluye:

- `deploy/` (en backend): plantillas para despliegue seguro (Nginx/Caddy/Traefik/Fail2ban).
- `tests/` (en backend): pruebas automatizadas con `pytest`.

---

## 2) Estructura raíz

- `.github/`: automatización CI/CD y utilidades del repositorio.
- `.vscode/`: configuración del workspace/editor.
- `backend/`: API + dominio + infraestructura + tests.
- `frontend/`: aplicación web Angular.

---

## 3) Backend (FastAPI)

## 3.1 Stack principal

Según `backend/requirements.txt`:

- `fastapi`, `uvicorn`
- `sqlalchemy`
- `pandas`, `openpyxl` (importación/exportación Excel)
- `PyJWT`, `passlib[bcrypt]`, `python-multipart`
- `python-dotenv`
- `pymysql` (MySQL/MariaDB)
- `pytest`, `httpx`
- `redis` (rate limiting distribuido opcional)

## 3.2 Organización por capas (`backend/app`)

- `main.py`: punto de entrada FastAPI, middlewares, inclusión de routers y tareas de startup.
- `settings.py`: carga/validación de variables de entorno.
- `application/`:
  - `dto/`
  - `use_cases/` (estructura preparada)
  - `validators/` (estructura preparada)
- `domain/`:
  - `models/` (entidades de negocio: agente, turno, horas, solicitudes, etc.)
  - `schemas/` (estructuras de intercambio y validación)
  - `repositories/` (abstracciones)
  - `services/` (servicios de dominio, p.ej. utilidades de calendario/horas)
- `infrastructure/`:    |
  - `db/` (engine/session, modelos ORM, bootstrap, migraciones)
  - `security/` (JWT, auditoría, rate limiter)
  - `repositories/` (implementaciones concretas)
  - `migrations/`, `triggers/`, `pdf_export/`, `auth/`
- `presentation/`:
  - `api/routers/` (endpoints por módulo)
  - `middlewares/`
  - `exceptions/`
  - `schemas/`

## 3.3 Routers API registrados

En `main.py`/`presentation/api/routers` se exponen rutas para:

- autenticación (`auth`)
- agentes
- turnos
- horas y registros de horas
- motivos
- dashboard
- importación
- resumen por motivo
- acumulado anual
- auditoría
- roles / usuarios
- solicitudes y cambios de turno
- asignaciones de calendario
- compartición de calendario por correo
- franjas horarias
- endpoints de Excel (habilitables por flags)

## 3.4 Seguridad y middlewares

Configuración observada en `main.py` + `settings.py`:

- `TrustedHostMiddleware`
- CORS configurable por entorno
- Cabeceras de seguridad (CSP, HSTS, X-Frame-Options, etc.)
- Middleware de CSRF para flujos con cookies
- Manejo centralizado de errores
- JWT como mecanismo principal de sesión/autorización

## 3.5 Base de datos y arranque

- `infrastructure/db/database.py` crea `engine` con `settings.DB_URL`.
- `main.py` ejecuta tareas de startup/lifespan para:
  - bootstrap de esquema (incluye SQLite local)
  - creación/normalización de tablas faltantes
  - parches de columnas/índices/FKs para compatibilidad con DBs legacy
  - seed opcional de franjas horarias
  - bootstrap opcional de usuario admin

## 3.6 Configuración por entorno

`settings.py` valida y exige mínimos (ejemplo):

- `DATABASE_URL` obligatorio
- `JWT_SECRET` obligatorio y >= 32 caracteres
- validación de CORS/hosts/samesite/seguridad
- banderas de funcionalidades (`ENABLE_*`)

En `backend/.env.example` están documentadas variables críticas:

- conexión DB y JWT
- CORS/hosts
- cookies + CSRF
- security headers/HSTS
- proxy trust y rate limit
- SMTP/correo
- bootstrap admin

## 3.7 Pruebas backend

`backend/tests/` contiene pruebas de:

- autenticación/autorización
- routers protegidos
- CRUD base
- hardening de seguridad
- reglas de clase de turno
- lógica de sobretiempos automáticos
- aprobaciones de solicitudes

`conftest.py` monta entorno de test con SQLite (`test.db`) y `TestClient` de FastAPI.

---

## 4) Frontend (Angular)

## 4.1 Stack principal

Según `frontend/package.json`:

- Angular `^21.2.x` (`core/common/router/forms/...`)
- `rxjs`, `zone.js`
- utilidades de exportación/reportes: `xlsx`, `jspdf`, `jspdf-autotable`, `file-saver`

Scripts principales:

- `start` → `ng serve`
- `build` → `ng build`
- `build:prod` → build producción + script `add-sri.js`
- `serve:prod` → servidor estático de build
- `test`, `lint`

## 4.2 Configuración Angular

`angular.json` define:

- proyecto app `frontend`
- `outputPath`: `dist/frontend`
- `proxyConfig`: `proxy.conf.json` para desarrollo
- reemplazo de environments en producción

## 4.3 Estructura de `src/app`

- `app.module.ts`: módulo raíz, interceptor JWT, wiring global.
- `app-routing.module.ts`: rutas con guards (`AuthGuard`, `GuestGuard`) y lazy loading.
- `main-nav.*`: navegación principal y UX global.
- `core/`:
  - `guards/`
  - `interceptors/`
  - `models/`
  - `services/` (agentes, turnos, asignaciones, dashboard, auth, etc.)
- `shared/`: utilidades compartidas.
- `modules/`: funcionalidades por dominio UI:
  - `dashboard`, `agentes`, `turnos`, `asignacion`, `calculo-horas`, `sobretiempos`,
    `reportes-operador`, `correos-historial`, `calidad`, `produccion`, `auth`, etc.

## 4.4 Ruteo funcional

Rutas protegidas (`canMatch: [AuthGuard]`) para la mayoría de módulos de negocio.
Ruta `auth` protegida por `GuestGuard`.
Ruta por defecto y fallback dirigen a `dashboard`.

## 4.5 Comunicación con backend

- En `environment.ts` y `environment.prod.ts`: `apiUrl: '/api'`.
- En `proxy.conf.json` (desarrollo): `'/api' -> http://localhost:8000` con `pathRewrite`.

Resultado: el frontend consume la API sin hardcodear host en cada servicio.

---

## 5) Convenciones de arquitectura observadas

1. **Separación por capas** en backend (domain/application/infrastructure/presentation).
2. **Router por recurso** en FastAPI.
3. **Validación fuerte de entorno** en `settings.py`.
4. **Seguridad por defecto** (headers, CSRF, host trust, JWT, rate limit).
5. **Frontend modular** con lazy loading y guards.
6. **Servicios core** centralizan acceso HTTP y reglas de cliente.

---

## 6) Flujo técnico resumido

1. Usuario navega en Angular (`frontend`).
2. Un service de `core/services` llama a `apiUrl` (`/api/...`).
3. En desarrollo, proxy Angular redirige al backend FastAPI (`localhost:8000`).
4. FastAPI enruta hacia `presentation/api/routers/*`.
5. Router usa capa de dominio/infraestructura + SQLAlchemy.
6. Respuesta JSON vuelve al frontend para renderizar módulos.

---

## 7) Carpetas operativas adicionales

- `backend/deploy/`: ejemplos de configuración para entornos productivos seguros:
  - Nginx / Nginx Windows
  - Caddy
  - Traefik
  - Fail2ban
- `frontend/scripts/`: utilidades post-build (`SRI`, servidor de producción local).

---

## 8) Resumen ejecutivo

El proyecto `centro` está construido como una solución completa de gestión operativa:

- **Backend FastAPI** robusto, endurecido en seguridad y con compatibilidad para esquemas legacy.
- **Frontend Angular** modular, con lazy loading, guards e integración limpia por proxy.
- **Pruebas automatizadas** backend para cubrir autenticación, reglas de negocio y seguridad.
- **Preparación de despliegue** con plantillas para distintas capas de infraestructura.
a 