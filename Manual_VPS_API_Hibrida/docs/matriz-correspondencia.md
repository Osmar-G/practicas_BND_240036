# Matriz de correspondencia

Trazabilidad entre las estructuras desplegadas, los recursos de la API, los
casos de prueba y los artefactos de Archify.

## Tablas PostgreSQL → recursos

| Estructura | Recurso / endpoint | Casos | CRUD |
|---|---|---|---|
| `db_users` | `/auth`, `/users`, `/users/:id/profile` | AU-01…AU-08, SQL-01…SQL-05 | CRUD + baja lógica |
| `tb_people` | `/users`, `/users/:id/profile` | SQL-01, SQL-04, INT-01 | CRU |
| `tb_buyer_orders` | `/orders`, `/cart/checkout` | SQL-06…SQL-09, INT-03, INT-05 | CRU (estado) |
| `tbd_order_items` | `/orders/:id/detail` | SQL-06, INT-03 | CR |
| `tb_carts` | `/cart` | — | CRUD (vaciar) |
| `tbd_carts_items` | `/cart/items` | — | CRUD |
| `tb_products` | `/products` | SQL-06…SQL-10 | CRUD |
| `tbd_products_users` | `/products/:id/sellers` | SQL-06 | CRD |
| `tbd_products_users_providers` | soporte del modelo | — | — |
| `tbc_categories` | `/categories` | SQL-09 | CRUD |
| `tbd_products_categories` | `/products` | SQL-06 | CRUD (reemplazo) |
| `tb_payment_methods` | compatibilidad | — | — |
| `tb_payments` | `/payments`, `/orders/:id/payments` | — | CRU |
| `tb_payment_transactions` | `/payments/:id/transactions` | — | CR |
| `tb_refunds` | `/payments/:id/refunds` | — | CRU |
| `tbc_payment_methods_types` | `/catalogs/payment-method-types` | — | CRUD |
| `tbd_user_payment_methods` | `/payment-methods` | — | CRUD |
| `tb_shipments` | `/shipments` | NS-09 | CRUD |
| `tb_returns` | `/returns` | — | CRUD |
| `tbd_return_items` | `/returns/:id` | — | CR |
| `tb_cancellations` | `/cancellations` | — | CRUD |
| `tbd_cancellation_items` | `/cancellations/:id` | — | CR |
| `tb_user_addresses` | `/users/:id/addresses` (espejo) | NS-01…NS-04 | CRUD |
| `tbd_address_components` | soporte del modelo | — | — |
| `tb_logs` | `/logs`, `/logs/sql` | LOG-01…LOG-06 | CR (automático) |
| `tbd_users_wishlist_products` | `/wishlist` | — | CRUD |

## Colecciones MongoDB → recursos

| Colección | Recurso / endpoint | Casos | Operaciones |
|---|---|---|---|
| `col_users_adress` | `/users/:id/addresses` | NS-01…NS-04 | Create, Read, Update, Delete lógico |
| `col_products_reviews` | `/products/:id/reviews` | NS-05…NS-08, GQL-01, GQL-02 | Create, Read, Update, Delete lógico |
| `col_shipment_tracking` | `/orders/:id/tracking` | NS-09…NS-12, INT-03 | Create, Read, Update, Delete lógico |
| `col_logs` | `/logs/nosql`, `/logs` | LOG-02, LOG-05 | Create (automático), Read |

## Operaciones híbridas

| Operación | PostgreSQL | MongoDB | Caso |
|---|---|---|---|
| Alta de pedido | `tb_buyer_orders`, `tbd_order_items`, stock | `col_shipment_tracking` | INT-03, INT-05 |
| Checkout del carrito | Pedidos por vendedor | Seguimiento por pedido | INT-03 |
| Detalle de pedido | Pedido, ítems, pagos, envíos | Último seguimiento | INT-01…INT-03 |
| Detalle de producto | Producto, categorías, vendedores | Resumen de reseñas | INT-02 |
| Perfil de usuario | `db_users`, `tb_people` | Domicilios | INT-01 |
| Bitácora unificada | `tb_logs` | `col_logs` | LOG-05 |

## Artefactos de Archify

| Artefacto | Archivo | Contenido |
|---|---|---|
| Arquitectura | `docs/archify/arquitectura-hibrida.html` | Componentes, redes, puertos y flujo. |
| MR | `docs/archify/mr-ecommerce.html` | Entidades y relaciones del esquema. |
| Secuencia híbrida | `docs/archify/secuencia-pedido.html` | Alta de pedido y fallo parcial. |
| Cobertura | `docs/archify/matriz-cobertura.html` | Estructuras → endpoints → casos. |
| Diccionarios | `docs/archify/diccionarios.html` | Tablas y colecciones con sus campos. |

Los artefactos son HTML autónomos (sin CDN) y se pueden abrir sin conexión,
imprimir o exportar. El código Mermaid equivalente está en
`MR_Modelo_Relacional.md` y `arquitectura.md`.

## Criterios de aceptación cubiertos

| Criterio de la guía | Evidencia |
|---|---|
| 01 · Stack del VPS conservado + API | `docker-compose.yml`, `docs/despliegue-vps.md`, `api/docker-compose.yml`. |
| 02 · Swagger HTTPS | `GET /docs`, `docs/openapi.json`, VPS-01. |
| 03 · MR, Schemas y diccionarios | `MR_Modelo_Relacional.md`, `diccionario-sql.md`, `diccionario-nosql.md`, artefactos Archify. |
| 04 · JWT y siete roles | `docs/roles.md`, casos AU. |
| 05 · CRUD, vistas y fallo parcial | `cobertura.md`, casos SQL/NS/INT. |
| 06 · Simulación parametrizable | `docs/despliegue-vps.md`, casos SIM. |
| 07 · `tb_logs` y `col_logs` | `cobertura.md`, casos LOG, `GET /logs/requests/:id`. |
| 08 · GraphQL y persistencia | `tests/run-graphql-tests.js`, VPS-02. |
| 09 · Reporte, exportaciones y scripts | Este manual, `tests/`, `docs/openapi.json`. |
