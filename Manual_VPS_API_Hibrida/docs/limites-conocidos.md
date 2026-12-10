# Límites conocidos y supuestos

Notas para interpretar correctamente los resultados. No son fallas de la API:
son decisiones de diseño o condiciones del entorno.

## Modelo de datos

- El modelo tiene **26 tablas**. La guía menciona 25 porque no cuenta
  `tb_logs` como parte del dominio de negocio. La API cubre las 26.
- `db_users.role` almacena seis roles persistidos (`superadmin`, `admin`,
  `seller`, `buyer`, `support`, `common`). `not_registered` es un visitante
  lógico y no se guarda.
- `tb_buyer_orders.buyer_ID` e `idempotency_key` provienen de
  `sql/01_api_migration.sql`. **Sin esa migración, los pedidos fallan.**
- `tb_payments` no tiene columna `status`; por eso no se expone un `DELETE`
  físico de pagos. La baja es lógica cuando la tabla lo permite.
- `tb_logs.table_operation` solo admite `Create`, `Read`, `Update`, `Delete`.
- `tbd_products_users_providers`, `tb_payment_methods` y
  `tbd_address_components` se conservan por compatibilidad con el modelo de la
  Unidad 1; no todos tienen endpoints dedicados.

## Migraciones

- `npm run db:migrate` aplica **todos** los `.sql`, incluidos los roles
  (`02`, `05`), que requieren `CREATEROLE`. Úsalo solo con un superusuario.
- `npm run db:migrate:api` aplica solo lo que la API necesita (`01`, `03`,
  `04`) y requiere permisos DDL sobre el esquema `ecommerce`.
- `npm run db:roles` es opcional y crea/refuerza roles de PostgreSQL.
- Todas las migraciones son idempotentes: pueden ejecutarse más de una vez.

## PostgreSQL y MongoDB

- La API **no crea bases nuevas**; usa `ecommerce_sql` y `ecommerce_nosql`
  existentes. Los datos previos se conservan.
- En domicilios, MongoDB es la fuente de verdad y `tb_user_addresses` es un
  espejo SQL. Si el espejo falla, la API compensa el documento.
- La escritura de pedidos es híbrida: primero confirma PostgreSQL y luego
  escribe el seguimiento en MongoDB. Si Mongo falla, responde `200` con
  `tracking_pending: true`; el pedido SQL no se pierde.
- Las referencias cruzadas (`user_id`, `product_id`, `order_id`,
  `shipment_id`) se validan contra PostgreSQL. Los documentos huérfanos se
  reportan en `GET /api/v1/simulation/statistics`.

## Pruebas

- Los casos NoSQL y GraphQL devuelven **`SKIP`** si el motor no está
  disponible. **`SKIP` no es aprobado**: con MongoDB y GraphQL arriba deben
  ejecutarse como `PASS`.
- `test:api` escribe datos de prueba. Al final elimina el usuario temporal, el
  domicilio, la reseña y el seguimiento; **conserva** el producto y el pedido
  para no romper la trazabilidad. Se identifican con el `RUN_ID` de la corrida.
- Ejecuta las pruebas contra una base de demostración, no contra datos reales.
- La simulación masiva (`test:load`) es exclusiva de `superadmin`, es
  determinista por `seed`, trabaja por lotes y **no borra** datos existentes.
  Los límites se controlan con `SIMULATION_MAX_COUNT`,
  `SIMULATION_MAX_BATCH` y `SIMULATION_JOB_RETENTION`.
- El job de simulación vive en memoria del proceso; si reinicias la API se
  pierde el estado del job, pero los datos escritos permanecen.

## GraphQL

- GraphQL se conserva de la Unidad 2 (`getReviewsByProduct`, `addReview`).
- `addReview` usa el JWT de la API; el `user_id` se deriva de `sub` y las
  referencias se validan en PostgreSQL.
- El secreto del servicio GraphQL debe coincidir con `JWT_SECRET` de la API.
- GraphQL es un servicio aparte (puerto `40461`). `test:graphql` necesita
  `GRAPHQL_URL`; desde el contenedor de la API usa
  `http://host.docker.internal:40461/graphql`.

## Red y despliegue

- El compose usa `extra_hosts: host.docker.internal:host-gateway` para llegar a
  los puertos publicados por los contenedores existentes.
- Si los servicios de datos no publican puertos en el host, une la API a la red
  interna existente y usa el nombre del contenedor como host. Está documentado
  en `docs/despliegue-vps.md`.
- El puerto publicado por defecto es `40462` (`API_HOST_PORT`). El proxy
  inverso termina TLS y reenvía a `api:4000`.
- El contenedor corre como usuario `node` (no root) y tiene healthcheck.

## Seguridad

- La API no devuelve contraseñas, hashes, JWT, secretos ni stack traces.
- `JWT_SECRET` debe tener al menos 32 caracteres; en producción se recomiendan
  64+. `SEED_PASSWORD` debe tener 8+.
- No se versiona `.env`; solo `.env.example`.
- Rota `JWT_SECRET` y `SEED_PASSWORD` cuando el entorno deje de ser de prueba.

## Codificación

- El código y los documentos usan UTF-8. En Windows/PowerShell, si ves acentos
  rotos en la consola, ejecuta `chcp 65001` antes de los comandos.
- `npm` en PowerShell se invoca como `npm.cmd`.
