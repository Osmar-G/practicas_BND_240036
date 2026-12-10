# Pendientes para ejecutar en el servidor

Este documento reúne **lo que no se puede cerrar desde el paquete** porque
depende del VPS, de credenciales reales o de una decisión del equipo. Está
escrito para quien va a desplegar y probar. En el código hay comentarios
`TODO(VPS)` en los mismos puntos.

> Orden sugerido: completa esta lista, ejecuta `npm run preflight`, después
> `npm run check:connections` y al final `docs/guia-pruebas.md`.

## 1. Credenciales y secretos (bloqueante)

- [ ] Crear/confirmar el usuario técnico de PostgreSQL `ecommerce_api` con DML
      sobre el esquema `ecommerce` (`api/sql/02_db_roles.sql`). Ajusta la clave
      en el script antes de aplicarlo y usa la misma en `.env`.
- [ ] Crear/confirmar el usuario técnico de MongoDB para la API
      (`api/mongodb/01_users_roles.js`) con acceso a `ecommerce_nosql`.
- [ ] Generar `JWT_SECRET` (64 hex) y usar **el mismo valor** en
      `GRAPHQL_JWT_SECRET`. GraphQL rechaza los tokens si no coinciden.
- [ ] Definir `SEED_PASSWORD` (mínimo 8 caracteres) y rotarla al terminar.
- [ ] Completar `POSTGRES_PASSWORD` y `MONGO_URI` reales. No dejar valores
      `REEMPLAZAR_*` ni `cambia-este`.

Generar el secreto:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 2. Esquema y migraciones (bloqueante si falta)

La API **no crea bases nuevas**. Solo aplica cambios idempotentes sobre las
bases existentes.

- [ ] Respaldo previo de PostgreSQL y MongoDB (ver `docs/despliegue-vps.md`).
- [ ] Aplicar `01`, `03` y `04` con un usuario que tenga DDL:

```bash
docker compose exec api npm run db:migrate:api
```

- [ ] Alternativa manual (si el usuario de la API no tiene DDL):

```bash
psql -U postgres -d ecommerce_sql -f api/sql/01_api_migration.sql
psql -U postgres -d ecommerce_sql -f api/sql/03_audit_triggers.sql
psql -U postgres -d ecommerce_sql -f api/sql/04_views.sql
```

- [ ] Verificar que `POSTGRES_SCHEMA=ecommerce` coincide con el esquema real.
      La API y GraphQL fijan `search_path` a ese valor.

## 3. Red, puertos y HTTPS

- [ ] Elegir una de las dos formas de conexión:

  **A. `host.docker.internal` (por defecto).** Requiere que PostgreSQL
  (`40456`) y MongoDB (`40459`) estén publicados en el host. No hay que tocar
  la red.

  **B. Red interna (lo que pide el manual).** Verifica la red real con
  `docker network ls`, define `EXISTING_NETWORK`, cambia en `.env`:

  ```env
  POSTGRES_HOST=postgres_db
  MONGO_URI=mongodb://usuario:clave@mongodb:27017/ecommerce_nosql?authSource=admin
  ```

  y levanta con el override:

  ```bash
  docker compose -f docker-compose.yml -f docker-compose.internal.yml up -d --build
  ```

- [ ] `PUBLIC_URL` y `CORS_ORIGIN` con el dominio real por **HTTPS**.
- [ ] DNS del subdominio apuntando al VPS y proxy inverso configurado
      (`deploy/Caddyfile` o `deploy/nginx-api.conf`).
- [ ] Firewall: permitir `80/443` y `22`; no exponer PostgreSQL/MongoDB a
      Internet. `40462` puede quedar solo para el proxy local.
- [ ] Verificar que `https://<dominio>/docs`, `/openapi.json`, `/health` y
      `/api/v1` responden desde una red externa.

> El puerto de la API es `40462` (`API_HOST_PORT`). GraphQL conserva `40461`.

## 4. GraphQL conservado (Unidad 2)

- [ ] Completar `api/graphql/.env` con `MONGO_URI`, `POSTGRES_*`,
      `POSTGRES_SCHEMA=ecommerce` y `GRAPHQL_JWT_SECRET`.
- [ ] Confirmar que el servicio GraphQL está levantado y que responde
      `GET /health` en `40461`.
- [ ] Probar `getReviewsByProduct` y `addReview` con un JWT emitido por la API.
      `addReview` exige `Authorization: Bearer <JWT>` y deja evento en
      `col_logs`.
- [ ] Los tests pueden apuntar a `GRAPHQL_URL=http://host.docker.internal:40461/graphql`.

## 5. Cuentas de prueba

- [ ] Ejecutar `npm run seed:users` con `SEED_PASSWORD` definida.
- [ ] Confirmar las cuentas y la segunda identidad de `seller`/`buyer`:

| Rol | Correos |
|---|---|
| `superadmin` | `superadmin@demo.mx` |
| `admin` | `admin@demo.mx` |
| `seller` | `seller@demo.mx`, `seller2@demo.mx` |
| `buyer` | `buyer@demo.mx`, `buyer2@demo.mx` |
| `support` | `support@demo.mx` |
| `common` | `common@demo.mx` |

- [ ] Probar acceso a recursos ajenos: `buyer2` no debe leer/modificar pedidos
      de `buyer`, y `seller2` no debe editar productos de `seller`.
- [ ] Cambiar/rotar las contraseñas demo si el entorno deja de ser de prueba.

## 6. Evidencias y datos del reporte

- [ ] Anotar la URL pública definitiva de Swagger.
- [ ] Guardar `docker compose ps`, `npm run check:connections` y los JSON de
      `api/tests/results/`.
- [ ] Completar en `Reporte_Unidad3_Equipo.pdf` los datos del equipo:
      integrantes, docente, grupo y URL del Swagger.
- [ ] Confirmar si quien prueba tendrá acceso al VPS o solo a la URL pública.
      Si solo tiene la URL, las pruebas se ejecutan desde Swagger/curl y no
      desde `docker compose exec`.

## 7. Comentarios `TODO(VPS)` en el código

| Archivo | Qué falta |
|---|---|
| `api/src/config/env.js` | `PUBLIC_URL` real por HTTPS y validación estricta de `JWT_SECRET`. |
| `api/src/docs/openapi.js` | Servidor remoto de Swagger tomado de `PUBLIC_URL`. |
| `api/graphql/src/index.js` | `POSTGRES_SCHEMA`/`search_path` y secreto compartido con la API. |
| `api/scripts/seed-users.js` | Rotar cuentas demo después de las pruebas. |
| `docker-compose.yml` | Elegir `host.docker.internal` o red interna. |
| `docker-compose.internal.yml` | Confirmar `EXISTING_NETWORK` y nombres de servicio reales. |

## 8. Lo que ya queda resuelto en el paquete

- Endpoints REST con prefijo `/api/v1`, JWT Bearer, RBAC y comprobación de
  propiedad.
- CRUD SQL y NoSQL, operaciones híbridas con fallo parcial e idempotencia de
  pedidos (`Idempotency-Key`).
- Auditoría correlacionada `tb_logs` + `col_logs` con `request_id`.
- Simulación masiva exclusiva de `superadmin`, parametrizable y con límites.
- Swagger UI con Authorize, OpenAPI exportable y `PUBLIC_URL` opcional.
- Pruebas ejecutables dentro del contenedor (`node tests/run-all.js`).
