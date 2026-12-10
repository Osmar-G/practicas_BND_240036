# Guía de pruebas · API REST híbrida (Unidad 3)

Guía reproducible para validar la API contra el stack existente del VPS.
Sigue las fases en orden. Cada fase indica el comando, el resultado esperado y
qué hacer si falla.

> Convención: los comandos se ejecutan desde la raíz del paquete
> (`Manual_VPS_API_Hibrida/`). En Windows/PowerShell usa `npm.cmd` y adapta las
> variables de entorno; el resto es equivalente.

## 0. Antes de empezar

Marca cada punto antes de correr nada:

- [ ] Docker y `docker compose` disponibles (`docker --version`, `docker compose version`).
- [ ] PostgreSQL existente responde en `40456` y MongoDB en `40459`.
- [ ] Tienes usuario/clave de la API para ambos motores.
- [ ] El esquema PostgreSQL se llama `ecommerce` y la base `ecommerce_sql`.
- [ ] La base MongoDB se llama `ecommerce_nosql`.
- [ ] Conoces la URL/subdominio público (si aplica) y el proxy está configurado.
- [ ] `.env` creado a partir de `.env.example` y **sin** secretos de ejemplo.

## 1. Validar y levantar el contenedor

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

**Esperado:** el servicio `api` aparece `running`/`healthy`. El healthcheck
consulta `http://127.0.0.1:4000/health` dentro del contenedor.

```bash
docker compose logs --tail=100 api
```

**Esperado:** mensaje de arranque sin errores de conexión ni de configuración.

## 2. Preparar la base de datos

La API necesita columnas, triggers y vistas de la Unidad 3. Son cambios
**idempotentes y no destructivos** sobre la base existente.

```bash
# Requiere un usuario con permisos DDL (dueño del esquema o administrador).
docker compose exec api npm run db:migrate:api

# Crea/actualiza una cuenta por rol con SEED_PASSWORD.
docker compose exec api npm run seed:users

# Verifica conexiones, 26 tablas, colecciones, índices y vistas.
docker compose exec api npm run check:connections
```

**Esperado en `check:connections`:** todos los bloques en `[OK]`. Como mínimo:

- Conexión PostgreSQL y MongoDB.
- 26 tablas (o más) en el esquema `ecommerce`.
- Columnas de la migración: `db_users.role`, `tb_buyer_orders.buyer_ID`,
  `tb_buyer_orders.idempotency_key`, columnas de auditoría en `tb_logs`.
- Colecciones `col_users_adress`, `col_products_reviews`,
  `col_shipment_tracking` y `col_logs`.
- Vistas MongoDB (`vw_*`) e índices.

Si el usuario de la API no tiene permisos DDL, un administrador debe aplicar
manualmente:

```bash
psql -U postgres -d ecommerce_sql -f api/sql/01_api_migration.sql
psql -U postgres -d ecommerce_sql -f api/sql/03_audit_triggers.sql
psql -U postgres -d ecommerce_sql -f api/sql/04_views.sql
```

## 3. Humo: salud, Swagger y login

```bash
curl -s http://127.0.0.1:40462/health
curl -s http://127.0.0.1:40462/openapi.json | head -c 200
```

**Esperado:** `health` responde `200` con estado OK; `openapi.json` devuelve el
documento con las rutas bajo `/api/v1`.

Abre Swagger:

- Local: `http://127.0.0.1:40462/docs`
- Público: `https://api.<tu-dominio>/docs`

Prueba de login:

```bash
curl -s -X POST http://127.0.0.1:40462/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"superadmin@demo.mx","password":"<SEED_PASSWORD>"}'
```

**Esperado:** `200` con `{ "data": { "token": "...", "user": { ... } } }`.
Copia el `token`, pulsa **Authorize** en Swagger y pega `Bearer <token>`.

Comprobación de identidad:

```bash
curl -s http://127.0.0.1:40462/api/v1/auth/me \
  -H "Authorization: Bearer <token>"
```

**Esperado:** `200` con `data.user.role = "superadmin"` y `data.person`.

## 4. Suites automatizadas

### Opción A · dentro del contenedor

```bash
docker compose exec api node tests/run-all.js
```

o por suite:

```bash
docker compose exec api npm run test:api
docker compose exec api npm run test:load
docker compose exec -e GRAPHQL_URL=http://host.docker.internal:40461/graphql \
  api npm run test:graphql
```

### Opción B · desde el host con Node 20

```bash
cd api
npm ci
API_URL=http://127.0.0.1:40462 \
GRAPHQL_URL=http://127.0.0.1:40461/graphql \
SEED_PASSWORD='<clave-demo>' \
npm run test:all
```

### Resultados de referencia

| Suite | PASS | FAIL | SKIP | Notas |
|---|---|---|---|---|
| `test:api` | 56 | 0 | 10 | Los `SKIP` son casos NoSQL que deben pasar con Mongo arriba. |
| `test:load` | 10 | 0 | 6 | Simulación exclusiva de `superadmin`. |
| `test:graphql` | — | — | — | Requiere el servicio GraphQL y el mismo `JWT_SECRET`. |

Interpretación:

- **PASS**: código y cuerpo esperados.
- **FAIL**: código/cuerpo distinto; el proceso termina con código 1.
- **SKIP**: dependencia no disponible (Mongo/GraphQL). **No es aprobado**; con
  los servicios levantados no debería haber `SKIP` en NoSQL/GraphQL.
- **WARN**: respuesta correcta con observación (por ejemplo, idempotencia no
  marcada).

Evidencia: cada corrida escribe `api/tests/results/api-<fecha>.json` y
`latest-api.json`. Para sacarla del contenedor:

```bash
docker compose cp api:/app/tests/results ./resultados-pruebas
```

## 5. Pruebas manuales del VPS

Estas no se automatizan porque dependen del entorno:

1. **HTTPS y Swagger externo:** abre `https://api.<dominio>/docs` desde una red
   externa, autoriza con JWT y ejecuta `GET /api/v1/products`.
2. **Persistencia:** `docker compose restart api` (sin `down -v`) y confirma que
   los datos siguen ahí y que `health` vuelve a `200`.
3. **Fallo parcial híbrido:** detén MongoDB y ejecuta un `POST /api/v1/orders`
   como `buyer`. **Esperado:** `200` con `tracking_pending: true`; el pedido SQL
   se conserva. Vuelve a levantar MongoDB.
4. **Seguridad:** intenta una escritura con un JWT vencido o adulterado.
   **Esperado:** `401`, sin stack trace ni datos sensibles.
5. **Bitácoras:** con el `request_id` de una petición, consulta
   `GET /api/v1/logs/requests/<request_id>` como `superadmin` y verifica la
   correlación `tb_logs` + `col_logs`.

## 6. Matriz de aceptación

| Criterio de la guía | Evidencia / prueba |
|---|---|
| 01 · Stack del VPS conservado + API | `docker compose ps`, `check:connections`, `docs/despliegue-vps.md`. |
| 02 · Swagger por HTTPS | `/docs`, `/openapi.json`, prueba manual 1. |
| 03 · MR, Schemas y diccionarios | `docs/MR_Modelo_Relacional.md`, `docs/diccionario-*.md`, `docs/archify/*.html`. |
| 04 · JWT y siete roles | `test:api` (AU-01…AU-08), `docs/roles.md`. |
| 05 · CRUD, vistas y fallo parcial | `test:api` (SQL/NS/INT), prueba manual 3. |
| 06 · Simulación parametrizable | `test:load`, `docs/despliegue-vps.md`. |
| 07 · `tb_logs` y `col_logs` | `test:api` (LOG), prueba manual 5. |
| 08 · GraphQL y persistencia | `test:graphql`, prueba manual 1/2. |
| 09 · Reporte y scripts | `Reporte_Unidad3_Equipo.pdf`, `tests/`, `docs/openapi.json`. |

La matriz detallada está en `docs/matriz-correspondencia.md` y los casos en
`api/tests/cases.md`.

## 7. Solución de problemas

| Síntoma | Revisa | Acción |
|---|---|---|
| Contenedor reinicia en bucle | `docker compose logs api` | Falta una variable obligatoria o `JWT_SECRET` es muy corto. |
| `check:connections` falla en PostgreSQL | `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_SCHEMA` | Corrige `.env` y reinicia. |
| `column "buyer_ID" does not exist` | Migración `01` | Ejecuta `db:migrate:api` con permisos DDL. |
| Mongo `Authentication failed` | `authSource` | Agrega `?authSource=admin` o el correcto. |
| `test:graphql` no conecta | `GRAPHQL_URL` | Dentro del contenedor usa `host.docker.internal:40461`. |
| `403` en simulación | Rol del token | Usa `superadmin@demo.mx`. |
| `409` en pedido | `Idempotency-Key` repetida | Usa una clave nueva por pedido. |
| `SKIP` masivos | Mongo caído o `MONGO_TIMEOUT_MS` bajo | Levanta Mongo y sube el timeout. |

## 8. Limpieza

```bash
docker compose down            # conserva datos y red
docker compose ps              # debe quedar vacío
```

**No uses `down -v`**: borraría volúmenes del compose de la API. Las bases
existentes del VPS no se tocan con este paquete.

## 9. Qué reportar

Al terminar, entrega:

1. Salida de `docker compose ps` y `check:connections`.
2. Resumen de `test:api`, `test:load` y `test:graphql` (PASS/FAIL/SKIP).
3. Los JSON de `tests/results/`.
4. Resultado de las pruebas manuales 1–5 con capturas.
5. Cualquier `FAIL` con su `request_id` para revisar la bitácora.
