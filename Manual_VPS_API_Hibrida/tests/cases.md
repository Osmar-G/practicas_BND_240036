# Casos de prueba · Unidad 3

Catálogo de casos de la API REST híbrida. Cada caso indica actor, solicitud,
resultado esperado y cómo se obtiene la evidencia. Los IDs `AU`, `SQL`, `NS`,
`INT`, `GQL`, `SIM`, `LOG`, `VAL` y `VPS` provienen de la Guía Práctica de la
Unidad 3; se conservan para facilitar la revisión.

## Ejecución

| Escenario | Comando | Evidencia |
|---|---|---|
| Identidad, SQL, NoSQL, integración, bitácoras y simulación | `npm run test:api` | `tests/results/api-*.json` |
| Carga y simulación masiva | `npm run test:load` | `tests/results/simulation-*.json` |
| GraphQL (`getReviewsByProduct`, `addReview`) | `npm run test:graphql` | `tests/results/graphql-*.json` |

Variables principales:

```powershell
$env:API_URL = 'https://api.proyectos-integradores-7b-itiid.tech'
$env:GRAPHQL_URL = 'https://api.proyectos-integradores-7b-itiid.tech/graphql'
$env:SEED_PASSWORD = '<clave-de-las-cuentas-demo>'
npm run test:api
```

> Los scripts no imprimen JWT, contraseñas ni hashes en la evidencia. Los
> valores sensibles se resumen u omiten.

Formato de evidencia por caso (guía, página 15): identificación (ID, fecha,
integrante, actor y rol), solicitud (URL, método, parámetros y cuerpo),
resultado (código esperado/obtenido y JSON), persistencia y auditoría
(`request_id`, evento en `tb_logs`/`col_logs`). Los JSON de `tests/results`
incluyen `http_status`, `duration_ms`, `url`, veredicto y estado de la corrida;
las consultas de bitácora se hacen con `GET /api/v1/logs`.

## Identidad y autorización

| ID | Caso | Actor | Esperado | Automatizado |
|---|---|---|---|---|
| AU-01 | Login válido de las seis identidades | los seis roles | `200`, JWT con rol real | Sí |
| AU-02 | Login con contraseña inválida | anónimo | `401`, evento denegado sin secretos | Sí |
| AU-03 | Acceso protegido sin JWT | anónimo | `401`, sin cambios | Sí |
| AU-04 | Catálogo público | `not_registered` | `200`, solo campos públicos | Manual / `GET /products` |
| AU-05 | `common`/`buyer` intenta cambiar rol | buyer/common | `403`, sin escalamiento | Sí |
| AU-06 | Seller edita producto de otro seller | seller | `403`/`404`, sin cambio | Manual |
| AU-07 | Support consulta y escritura no autorizada | support | Lectura acorde a matriz, escritura `403` | Sí (lectura de usuarios `403`) |
| AU-08 | Admin/superadmin operación administrativa y límites | admin/superadmin | Permisos de matriz | Sí |

Solicitud de referencia:

```http
POST /api/v1/auth/login
Content-Type: application/json

{ "email": "buyer@demo.mx", "password": "<clave>" }
```

Respuesta: `200 { "data": { "token": "...", "token_type": "Bearer", "user": { "id": 4, "role": "buyer" } } }`.

## SQL (PostgreSQL)

| ID | Caso | Actor | Endpoint | Esperado | Automatizado |
|---|---|---|---|---|---|
| SQL-01 | Crear usuario autorizado | admin | `POST /users` | `201`, fila y hash | Sí |
| SQL-02 | Email duplicado | admin | `POST /users` | `409` | Sí |
| SQL-03 | Consultar usuarios con filtros | admin | `GET /users?email=` | `200` paginado | Sí |
| SQL-04 | Actualizar perfil propio | common | `PATCH /users/{id}` | `200` | Sí |
| SQL-05 | Dar de baja usuario | admin | `DELETE /users/{id}` | `200`, baja lógica | Sí |
| SQL-06 | Crear producto | seller | `POST /products` | `201`, vendedor y categoría válidos | Sí |
| SQL-07 | Consultar productos | visitante | `GET /products` | `200`, filtros y paginación | Sí |
| SQL-08 | Actualizar precio/existencia | seller | `PATCH /products/{id}` | `200` | Sí |
| SQL-09 | Producto con precio/referencia inválida | seller | `POST /products` | `422`/`409` sin alta | Sí |
| SQL-10 | Desactivar producto | seller/admin | `DELETE /products/{id}` | `200`, integridad preservada | Manual |

Cuerpo de `POST /products`:

```json
{
  "SKU": "API-DEMO-001",
  "name": "Producto de prueba",
  "current_price": 199.9,
  "current_stock": 25,
  "category_ids": [1]
}
```

## NoSQL (MongoDB)

| ID | Caso | Actor | Endpoint | Esperado | Automatizado |
|---|---|---|---|---|---|
| NS-01 | Crear domicilio | buyer | `POST /users/{id}/addresses` | `201`, usuario SQL existente | Sí |
| NS-02 | Consultar domicilios propios | buyer | `GET /users/{id}/addresses` | `200`, filtros y propiedad | Sí |
| NS-03 | Actualizar domicilio | buyer | `PATCH /users/{id}/addresses/{aid}` | `200`, antes/después auditado | Sí |
| NS-04 | Eliminar/desactivar domicilio | buyer | `DELETE /users/{id}/addresses/{aid}` | `200` | Sí |
| NS-05 | Crear reseña | buyer | `POST /products/{id}/reviews` | `201`, autor/producto válidos | Sí |
| NS-06 | Consultar reseñas | público | `GET /products/{id}/reviews` | `200`, filtros y paginación | Sí |
| NS-07 | Editar reseña propia | buyer | `PATCH /products/{pid}/reviews/{rid}` | `200` | Sí |
| NS-08 | Eliminar/desactivar reseña | buyer/staff | `DELETE /products/{pid}/reviews/{rid}` | `200` | Sí |
| NS-09 | Crear seguimiento | seller/staff | `POST /orders/{id}/tracking` | `201`, referencia y estado válidos | Sí |
| NS-10 | Consultar seguimiento | buyer | `GET /orders/{id}/tracking` | `200`, historial ordenado | Sí |
| NS-11 | Registrar evento/estado | seller/staff | `PATCH /orders/{id}/tracking/{tid}` | `200` | Sí |
| NS-12 | Baja de seguimiento | seller/staff | `DELETE /orders/{id}/tracking/{tid}` | `200` o restricción documentada | Sí |

> Los casos NS se marcan `SKIP` cuando MongoDB no está disponible (`503`); no
> se consideran aprobados hasta ejecutarlos contra el VPS.

## Integración híbrida

| ID | Caso | Endpoint | Esperado | Automatizado |
|---|---|---|---|---|
| INT-01 | Perfil SQL + domicilios NoSQL | `GET /users/{id}/profile` | `200` con `engines.sql` y `engines.mongo` | Sí |
| INT-02 | Producto SQL + reseñas NoSQL | `GET /products/{id}/detail` y `/reviews` | `200` con agregados | Sí (parcial) |
| INT-03 | Pedido + seguimiento con `request_id` | `POST /orders`, `POST /orders/{id}/tracking` | Éxito y misma correlación | Sí |
| INT-04 | Documento con ID SQL inexistente | `POST /products/999999/reviews` | `4xx`, sin huérfano | Manual |
| INT-05 | Fallo controlado de MongoDB | `POST /orders` | `200/202` con `tracking_pending: true` | Manual (detener Mongo) |

## GraphQL

| ID | Caso | Esperado | Automatizado |
|---|---|---|---|
| GQL-01 | Query `getReviewsByProduct` con filtro y paginación | Datos coherentes con `col_products_reviews` | Sí (`npm run test:graphql`) |
| GQL-02 | Mutation `addReview` autorizada y denegada | Persistencia + auditoría; error GraphQL sin JWT | Sí |

Consulta:

```graphql
query {
  getReviewsByProduct(product_id: 1, limit: 10, offset: 0) {
    _id product_id user_id rating title comment status created_at
  }
}
```

Mutación (cabecera `Authorization: Bearer <JWT>`):

```graphql
mutation {
  addReview(product_id: 1, rating: 5, comment: "Reseña desde GraphQL") {
    _id success message
  }
}
```

## Simulación masiva

| ID | Caso | Endpoint | Esperado | Automatizado |
|---|---|---|---|---|
| SIM-01 | Simular usuarios, productos y catálogos | `POST /simulation/users`, `/products` | Conteos reales | Sí |
| SIM-02 | Simular pedidos y detalles | `POST /simulation/orders` | Importes y relaciones coherentes | Sí |
| SIM-03 | Simular las tres colecciones | `/addresses`, `/reviews`, `/shipment-tracking` | Referencias SQL válidas | Sí |
| SIM-04 | Simulación coordinada | `POST /simulation/full` | Volumen, tiempos y resultados | Sí |
| SIM-05 | Cantidad inválida o rol no autorizado | `POST /simulation/users` | `422`/`403` sin ejecución | Sí |

Ejemplo de solicitud completa:

```json
{
  "users": 20,
  "products": 20,
  "orders": 20,
  "addresses": 20,
  "reviews": 20,
  "tracking": 20,
  "seed": 2026,
  "batch_size": 10
}
```

Respuesta: `201 { "data": { "job_id": "...", "status": "SUCCESS", "created": { ... }, "duration_ms": 1234 } }`.
Consulta posterior: `GET /simulation/jobs/{job_id}` y `GET /simulation/statistics`.

## Bitácoras

| ID | Caso | Endpoint | Esperado | Automatizado |
|---|---|---|---|---|
| LOG-01 | Bitácora SQL por actor y fecha | `GET /logs/sql?actor_role=&from=&to=` | Eventos coincidentes | Sí |
| LOG-02 | Bitácora NoSQL por operación y rol | `GET /logs/nosql?operation=&actor_role=` | Eventos coincidentes | Sí |
| LOG-03 | Verificar Create/Read/Update/Delete | `GET /logs` | Eventos automáticos con antes/después | Sí (consulta) |
| LOG-04 | Login fallido y acceso denegado | `GET /logs?outcome=DENIED` | Evento trazable sin secreto | Manual |
| LOG-05 | Correlacionar escritura híbrida | `GET /logs/requests/{requestId}` | Eventos de ambos motores | Sí |
| LOG-06 | Error/fallo parcial y acceso restringido | `GET /logs` como buyer | `403`; error registrado | Sí |

Todas las solicitudes envían `x-request-id`; la respuesta lo devuelve en la
cabecera `X-Request-Id` para correlacionar `tb_logs` y `col_logs`.

## Validación y disponibilidad

| ID | Caso | Esperado | Automatizado |
|---|---|---|---|
| VAL-01 | JSON inválido o campos no permitidos | `400`/`422`, sin persistencia | Parcial (campos inválidos) |
| VAL-02 | ID inexistente y paginación inválida | `404` y `400`/`422` | Sí (`/products/999999999/detail`) |
| VPS-01 | Swagger desde red externa | HTTPS funcional y respuesta real | Manual |
| VPS-02 | Reiniciar/recrear sin borrar volúmenes | Datos conservados | Manual |
| VPS-03 | `health`, GraphQL y administradores web | Servicios disponibles y protegidos | Manual |

Comandos de VPS-02 (no usar `down -v`):

```bash
docker compose -f docker-compose.vps.yml restart
docker compose -f docker-compose.vps.yml ps
curl -fsS https://api.TU-DOMINIO.tech/health
```

## Criterio de aceptación

- `npm run test:api` sin `FAIL` en las verificaciones obligatorias.
- `npm run test:load` con crecimiento de usuarios, productos y pedidos, y
  `invalid_references` en cero cuando MongoDB está disponible.
- `npm run test:graphql` con `GQL-01` y `GQL-02` aprobados.
- Casos manuales (`AU-04`, `AU-06`, `SQL-10`, `INT-04`, `INT-05`, `LOG-04`,
  `VAL-01`, `VPS-01` a `VPS-03`) documentados con captura y `request_id` en el
  reporte PDF.

## Entidades adicionales de la matriz

La cobertura completa de las 26 tablas y 4 colecciones está en
`docs/cobertura.md`. Para las entidades de posventa se recomienda ejecutar al
menos un caso por recurso desde Swagger:

| Recurso | Endpoints base |
|---|---|
| Carrito | `GET/POST/DELETE /cart`, `POST /cart/checkout` |
| Pagos | `POST /orders/{id}/payments`, `GET /orders/{id}/payments` |
| Envíos | `GET/POST /shipments` |
| Devoluciones | `GET/POST /returns` |
| Cancelaciones | `GET/POST /cancellations` |
| Lista de deseos | `GET/POST/DELETE /wishlist` |
| Métodos de pago | `GET/POST/PATCH/DELETE /payment-methods` |
| Catálogos | `GET /catalogs/roles`, `/catalogs/statuses`, `/catalogs/payment-method-types` |
