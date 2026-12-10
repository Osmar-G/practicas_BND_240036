# Despliegue de la API híbrida en el VPS

Esta guía integra la API REST con el stack que **ya existe** en el VPS de la
Unidad 2. No se crean bases nuevas ni se reemplazan PostgreSQL, MongoDB,
pgAdmin, Mongo Express o GraphQL.

## 1. Inventario de servicios existentes

| Servicio | Contenedor de referencia | Puerto host | Uso |
|---|---|---:|---|
| PostgreSQL (Unidad 1) | `postgres_db` | `40456` | Base `ecommerce_sql` |
| pgAdmin | `pgadmin` | `40458` | Administración SQL |
| MongoDB (Unidad 2, `--auth`) | `mongodb` | `40459` | Base `ecommerce_nosql` |
| Mongo Express | `mongo_express` | `40460` | Administración NoSQL |
| GraphQL (Unidad 2) | `graphql_api` | `40461` | `POST/GET /graphql` |
| **API REST (nueva)** | `ecommerce_api_vps` | **`40462`** | `/api/v1`, `/docs`, `/health` |

> El puerto `40462` es la propuesta por defecto (`API_HOST_PORT`). Puedes usar
> otro libre; solo debe coincidir con el proxy inverso.

Nombres reales de contenedores y red:

```bash
docker ps --format 'table {{.Names}}\t{{.Ports}}\t{{.Status}}'
docker network ls
```

## 2. Requisitos previos

1. Docker y Docker Compose instalados en el VPS.
2. DNS `api.<tu-dominio>` apuntando a la IP del VPS (para HTTPS).
3. Credenciales de PostgreSQL y MongoDB (no se versionan).
4. Respaldos recientes:

```bash
# PostgreSQL (ajusta usuario/base)
docker exec postgres_db pg_dump -U <usuario> -d ecommerce_sql -Fc > /root/backup_sql_$(date +%F).dump

# MongoDB
docker exec mongodb mongodump --uri="mongodb://<usuario>:<clave>@127.0.0.1:27017/?authSource=admin" \
  --db ecommerce_nosql --archive=/tmp/ecommerce_nosql.gz --gzip
docker cp mongodb:/tmp/ecommerce_nosql.gz /root/backup_nosql_$(date +%F).gz
```

## 3. Preparar variables de entorno

```bash
cd /opt/ecommerce-api        # ruta donde se copió el proyecto
cp .env.vps.example .env.vps
nano .env.vps
chmod 600 .env.vps
```

Valores que **debes** cambiar:

- `JWT_SECRET` (64 hex) y `GRAPHQL_JWT_SECRET` (el mismo valor).
- `POSTGRES_PASSWORD` o `DATABASE_URL`.
- `MONGO_URI` con usuario/clave y `authSource=admin`.
- `PUBLIC_URL` y `CORS_ORIGIN` con el dominio real.
- `SEED_PASSWORD` para usuarios sintéticos.
- `SIMULATION_MAX_COUNT` / `SIMULATION_MAX_BATCH` según RAM/CPU.

Genera el secreto:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### ¿`host.docker.internal` o nombre de contenedor?

- `host.docker.internal` funciona con `extra_hosts` del compose y usa los
  puertos publicados (`40456`, `40459`). Es la opción por defecto y no requiere
  conocer la red interna.
- Si prefieres red interna, agrega la red externa al compose y usa
  `POSTGRES_HOST=postgres_db`, `MONGO_URI=mongodb://usuario:clave@mongodb:27017/...`.
  La red debe existir; verifica con `docker network ls`.

## 4. Verificar conexiones antes de levantar la API

```bash
ENV_FILE=.env.vps npm run check:connections
```

El script comprueba:

- conexión PostgreSQL, 26 tablas, migración `buyer_ID`/`idempotency_key` y vistas;
- conexión MongoDB, cuatro colecciones, cinco vistas e índices;
- conteo de documentos y de eventos de `tb_logs`.

Si falla la migración:

```bash
ENV_FILE=.env.vps npm run db:migrate
```

> `db:migrate` aplica `sql/00_schema_postgresql.sql` a `sql/04_views.sql` en
> orden. Es idempotente (`CREATE TABLE IF NOT EXISTS`). No borra datos.

### Crear usuario técnico de PostgreSQL (mínimo privilegio)

```bash
docker exec -i postgres_db psql -U <admin> -d ecommerce_sql < sql/02_db_roles.sql
```

Ajusta la contraseña del rol `ecommerce_api` en ese script **antes** de
ejecutarlo y usa la misma en `.env.vps`.

### Crear usuario técnico de MongoDB

```bash
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  < mongodb/01_users_roles.js
```

## 5. Construir y levantar la API

```bash
docker compose -f docker-compose.vps.yml config --quiet
docker compose -f docker-compose.vps.yml up -d --build
docker compose -f docker-compose.vps.yml ps
docker compose -f docker-compose.vps.yml logs --tail=100 api
```

Comprobaciones locales en el VPS:

```bash
curl -fsS http://127.0.0.1:40462/health
curl -fsS http://127.0.0.1:40462/openapi.json | head -c 200
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:40462/docs
```

## 6. HTTPS con proxy inverso

### Opción A: Caddy (recomendada)

```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo sed -i 's/api.proyectos-integradores-7b-itiid.tech/api.TU-DOMINIO.tech/' /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy obtiene el certificado automáticamente si el DNS ya apunta al VPS.

### Opción B: Nginx + Certbot

```bash
sudo cp deploy/nginx-api.conf /etc/nginx/sites-available/ecommerce-api
sudo ln -s /etc/nginx/sites-available/ecommerce-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.TU-DOMINIO.tech
```

Resultado esperado:

| URL | Uso |
|---|---|
| `https://api.TU-DOMINIO.tech/docs` | Swagger UI con Authorize |
| `https://api.TU-DOMINIO.tech/openapi.json` | Contrato OpenAPI |
| `https://api.TU-DOMINIO.tech/api/v1` | Base REST |
| `https://api.TU-DOMINIO.tech/health` | Salud sin secretos |
| `https://api.TU-DOMINIO.tech:40461/graphql` | GraphQL conservado |

## 7. Firewall

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80,443/tcp
# Opcional: restringir la API directa al proxy local.
sudo ufw deny 40462/tcp
sudo ufw enable
```

No expongas `40456` (PostgreSQL) ni `40459` (MongoDB) a Internet sin
restricción por IP/VPN. Conserva `40458` y `40460` detrás de firewall o VPN.

## 8. Verificación remota (VPS-01, VPS-02, VPS-03)

1. **VPS-01:** abre `https://api.TU-DOMINIO.tech/docs`, usa Authorize con el
   JWT de `POST /api/v1/auth/login` y ejecuta `GET /api/v1/products`.
2. **VPS-02:** reinicia sin borrar volúmenes:

```bash
docker compose -f docker-compose.vps.yml restart
# o recrea el contenedor:
docker compose -f docker-compose.vps.yml up -d --force-recreate
```

   Después repite un `GET /api/v1/users` y comprueba que los datos siguen.
   **No ejecutes `down -v`.**
3. **VPS-03:** verifica `/health`, `GET /api/v1/catalogs/roles`, el endpoint
   GraphQL y los administradores web.

## 9. Persistencia y actualizaciones

- Los datos viven en los volúmenes de las Unidades 1 y 2; la API no crea
  volúmenes propios.
- Para actualizar la API:

```bash
git pull
docker compose -f docker-compose.vps.yml up -d --build
docker compose -f docker-compose.vps.yml logs --tail=50 api
```

- Los cambios de esquema se aplican con `sql/` y `mongodb/`, nunca editando
  datos a mano.

## 10. Reversión

```bash
docker compose -f docker-compose.vps.yml down
# Restaurar imagen anterior si se etiquetó:
docker tag ecommerce-hybrid-api:anterior ecommerce-hybrid-api:1.0.0
docker compose -f docker-compose.vps.yml up -d
```

Los datos permanecen intactos tras `down` (sin `-v`).

## 11. Problemas comunes

| Síntoma | Causa probable | Acción |
|---|---|---|
| `/health` = `degraded` | Credenciales o puerto incorrectos | Revisa `.env.vps` y `check:connections` |
| `ECONNREFUSED host.docker.internal:40456` | Postgres no escucha en el host o firewall | Verifica `docker ps` y `ss -lntp` |
| `Authentication failed` en Mongo | `authSource` o usuario incorrecto | Ajusta `MONGO_URI` |
| `permission denied for table` | Rol SQL sin privilegios | Aplica `sql/02_db_roles.sql` |
| Swagger carga sin esquemas | `SWAGGER_ENABLED=false` | Actívalo y recrea el contenedor |
| 502 en HTTPS | API caída o puerto distinto | `docker compose ... ps` y `logs` |
