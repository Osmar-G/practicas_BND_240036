# API REST híbrida E-Commerce · paquete para pruebas (Unidad 3)

Este paquete contiene **solo la API** de la Unidad 3 y todo lo necesario para
probarla contra el stack que ya está levantado en el VPS (PostgreSQL, MongoDB,
Mongo Express y GraphQL de las unidades anteriores). **No crea bases nuevas ni
reemplaza los servicios existentes**: agrega un contenedor de API y, si hace
falta, aplica cambios de esquema idempotentes sobre la base actual.

> Este README es la entrada para quien va a **probar**. La documentación de
> diseño (arquitectura, diccionarios, cobertura, reporte) está en `docs/` y en
> `Reporte_Unidad3_Equipo.pdf`.

## Qué incluye

| Ruta | Contenido |
|---|---|
| `api/` | Código fuente, `Dockerfile`, migraciones SQL, scripts MongoDB, GraphQL conservado y pruebas. |
| `docker-compose.yml` | Compose que construye `./api` y publica la API en `${API_HOST_PORT}` (40462 por defecto). |
| `.env.example` | Plantilla de variables. **Cópiala a `.env` y completa credenciales.** |
| `docs/` | Arquitectura, modelo relacional, diccionarios, cobertura, roles, OpenAPI, guía de pruebas y artefactos Archify. |
| `tests/` | Casos de prueba y evidencia de la validación local (copia de referencia). |
| `Reporte_Unidad3_Equipo.pdf` | Reporte técnico de la unidad. |

## Qué NO incluye

- Contenedores de PostgreSQL, MongoDB, pgAdmin, Mongo Express ni GraphQL: ya
  existen en el VPS y **se conservan**.
- Bases de datos nuevas, volúmenes nuevos ni datos de producción.
- Secretos reales: `.env` no se versiona; las credenciales se entregan por el
  canal acordado.

## Arquitectura y puertos

| Servicio | Puerto VPS | Estado |
|---|---|---|
| PostgreSQL `ecommerce_sql` | `40456` | Existente (Unidad 1). |
| pgAdmin | `40458` | Existente. |
| MongoDB `ecommerce_nosql` | `40459` | Existente (Unidad 2). |
| Mongo Express | `40460` | Existente. |
| GraphQL | `40461` | Existente (Unidad 2). |
| **API REST (nueva)** | **`40462`** | La levanta este paquete. |

La API usa `extra_hosts: host.docker.internal:host-gateway` para llegar a los
puertos publicados por los otros contenedores. Si prefieres unirla a la red
interna existente, cambia `POSTGRES_HOST`/`MONGO_URI` por el nombre del
contenedor y levanta con `docker-compose.internal.yml` (ver
`docs/despliegue-vps.md`). Los pasos que dependen del VPS están en
[`docs/pendientes-servidor.md`](docs/pendientes-servidor.md).

## Requisitos previos

1. Docker Engine 24+ y Docker Compose v2 en el servidor.
2. PostgreSQL y MongoDB existentes, accesibles desde el host en `40456` y
   `40459`.
3. Un usuario de PostgreSQL para la API con permisos DML sobre el esquema
   `ecommerce` (o el usuario dueño del esquema para aplicar migraciones).
4. Un usuario de MongoDB para la API con acceso a `ecommerce_nosql`.
5. Un proxy inverso (Caddy/Nginx) si se va a publicar por HTTPS.

## Puesta en marcha (3 pasos)

### 1. Configurar variables

```bash
cp .env.example .env
# Edita .env con: POSTGRES_*, MONGO_URI, JWT_SECRET, SEED_PASSWORD y PUBLIC_URL.
```

Valores mínimos que debes revisar:

| Variable | Ejemplo | Nota |
|---|---|---|
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | `ecommerce_api` / `...` | Usuario de la API, no `postgres`. |
| `MONGO_URI` | `mongodb://api_ecommerce:...@host.docker.internal:40459/ecommerce_nosql?authSource=admin` | Incluye `authSource`. |
| `JWT_SECRET` | 64+ caracteres aleatorios | Genera con `openssl rand -hex 48`. |
| `SEED_PASSWORD` | clave de las cuentas demo | Mínimo 8 caracteres. |
| `API_HOST_PORT` | `40462` | Puerto publicado en el host. |
| `PUBLIC_URL` | `https://api.<tu-dominio>` | URL pública detrás del proxy. |

### 2. Construir y levantar

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs -f api
```

La API queda escuchando en `http://127.0.0.1:40462`.

### 3. Preparar la base y verificar

```bash
# Migraciones de la API (columnas, triggers y vistas). Requiere permisos DDL.
docker compose exec api npm run db:migrate:api

# Cuentas demo (una por rol). Usa SEED_PASSWORD del .env.
docker compose exec api npm run seed:users

# Verificación de conectividad, tablas, colecciones, índices y vistas.
docker compose exec api npm run check:connections
```

Si tu usuario de API **no** tiene permisos de administrador, pide que un
administrador aplique una vez:

```bash
psql -U postgres -d ecommerce_sql -f api/sql/01_api_migration.sql
psql -U postgres -d ecommerce_sql -f api/sql/03_audit_triggers.sql
psql -U postgres -d ecommerce_sql -f api/sql/04_views.sql
```

`npm run db:roles` (roles `ecommerce_api`, `graphql_reader`) es opcional y
requiere un usuario con `CREATEROLE`.

## Verificación rápida

```bash
curl http://127.0.0.1:40462/health
curl http://127.0.0.1:40462/openapi.json | head
```

- Swagger UI: `http://127.0.0.1:40462/docs` (o `https://api.<dominio>/docs`).
- Health: `http://127.0.0.1:40462/health`.
- OpenAPI: `http://127.0.0.1:40462/openapi.json`.

En Swagger usa **Authorize → Bearer** con el `token` que devuelve
`POST /api/v1/auth/login`.

## Ejecutar las pruebas

### Opción A · dentro del contenedor (no requiere Node en el host)

```bash
# Batería completa: API + simulación + GraphQL
docker compose exec api node tests/run-all.js

# Solo API
docker compose exec api npm run test:api

# Simulación masiva (solo superadmin)
docker compose exec api npm run test:load

# GraphQL (apunta al servicio que ya existe en el host)
docker compose exec -e GRAPHQL_URL=http://host.docker.internal:40461/graphql \
  api npm run test:graphql
```

Para guardar la evidencia generada dentro del contenedor:

```bash
docker compose cp api:/app/tests/results ./resultados-pruebas
```

### Opción B · desde el host (requiere Node.js 20)

```bash
cd api
npm ci
API_URL=http://127.0.0.1:40462 \
GRAPHQL_URL=http://127.0.0.1:40461/graphql \
SEED_PASSWORD='<clave-demo>' \
npm run test:all
```

En PowerShell:

```powershell
$env:API_URL = 'http://127.0.0.1:40462'
$env:GRAPHQL_URL = 'http://127.0.0.1:40461/graphql'
$env:SEED_PASSWORD = '<clave-demo>'
npm.cmd run test:all
```

### Resultados esperados

| Suite | Resultado de referencia (validación local) |
|---|---|
| `test:api` | `PASS: 56  FAIL: 0  SKIP: 10  WARN: 0` |
| `test:load` | `PASS: 10  FAIL: 0  SKIP: 6` |
| `test:graphql` | Depende del servicio GraphQL y su secreto. |

Los `SKIP` corresponden a casos NoSQL/GraphQL cuando el motor no está
disponible. **Un `SKIP` no cuenta como aprobado**: con MongoDB y GraphQL
levantados deben ejecutarse como `PASS`. La guía detallada, criterios de
aceptación y solución de problemas están en
[`docs/guia-pruebas.md`](docs/guia-pruebas.md).

## Cuentas demo

`npm run seed:users` crea (o actualiza) una cuenta por rol:

| Rol | Correo |
|---|---|
| `superadmin` | `superadmin@demo.mx` |
| `admin` | `admin@demo.mx` |
| `seller` | `seller@demo.mx` |
| `buyer` | `buyer@demo.mx` |
| `support` | `support@demo.mx` |
| `common` | `common@demo.mx` |

La contraseña es el valor de `SEED_PASSWORD`. Cámbiala después de las pruebas
si el entorno deja de ser de demostración.

## Estructura del paquete

```text
Manual_VPS_API_Hibrida/
├── README.md                 ← este archivo
├── docker-compose.yml        ← API únicamente
├── .env.example
├── api/                      ← código, Dockerfile, SQL, MongoDB, GraphQL, tests
├── docs/                     ← diseño, cobertura, guía de pruebas, OpenAPI, Archify
├── tests/                    ← casos y evidencia local de referencia
└── Reporte_Unidad3_Equipo.pdf
```

## Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `check:connections` falla en PostgreSQL | Host/puerto/credenciales o esquema inexistente | Revisa `POSTGRES_*` y que el esquema sea `ecommerce`. |
| Falla Mongo con `Authentication failed` | Falta `authSource=admin` o usuario incorrecto | Ajusta `MONGO_URI`. |
| `column "buyer_ID" does not exist` | No se aplicó `01_api_migration.sql` | Ejecuta `npm run db:migrate:api` con permisos DDL. |
| `test:graphql` no conecta | `GRAPHQL_URL` apunta a `127.0.0.1` desde otro contenedor | Usa `host.docker.internal:40461`. |
| `SKIP` en casos NoSQL | MongoDB no responde desde la API | Verifica `MONGO_URI`, red y `MONGO_TIMEOUT_MS`. |
| `401` en Swagger | Token vencido o sin `Bearer` | Vuelve a hacer login y pulsa Authorize. |

Más detalle en [`docs/guia-pruebas.md`](docs/guia-pruebas.md) y
[`docs/limites-conocidos.md`](docs/limites-conocidos.md).

## Seguridad

- No subas `.env` al repositorio ni lo compartas por canales públicos.
- Rota `JWT_SECRET` y `SEED_PASSWORD` si el entorno deja de ser de prueba.
- La API no devuelve hashes, JWT, secretos ni stack traces.
- La simulación masiva es exclusiva de `superadmin` y conserva los datos
  existentes; escribe datos sintéticos identificables por `job_id`.

## Evidencias

- `tests/results/` (en `api/`) guarda la evidencia JSON de cada corrida.
- En el VPS, ejecuta las pruebas y copia `api:/app/tests/results` a un
  directorio de evidencias antes de apagar el contenedor.
- La validación local de referencia está en `tests/results/` de este paquete.
