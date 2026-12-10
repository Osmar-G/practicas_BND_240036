# Cobertura de las 26 tablas y 4 colecciones

El modelo de la Unidad 1/2 contiene **26 tablas**; la guía de la Unidad 3 menciona 25 porque no cuenta `tb_logs` como parte del dominio de negocio. La API cubre las 26: las 25 de negocio más la bitácora SQL. Las tablas que no tienen un endpoint dedicado se usan desde la lógica de pedidos, pagos, posventa o se conservan como soporte del modelo relacional.

## Tablas PostgreSQL

| # | Tabla | Propósito | Endpoints / operaciones de la API |
|---|---|---|---|
| 1 | `db_users` | Cuentas, credenciales, rol y estado. | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`; `GET/POST /users`; `GET/PATCH/DELETE /users/:id`; `GET /users/:id/profile`. |
| 2 | `tb_people` | Datos personales del usuario. | `POST /auth/register`; `POST /users`; `PATCH /users/:id`; `GET /users/:id/profile`. |
| 3 | `tb_buyer_orders` | Cabecera del pedido por vendedor. | `GET/POST /orders`; `GET /orders/:id`; `GET /orders/:id/detail`; `PATCH /orders/:id/status`; creación desde `POST /cart/checkout`. |
| 4 | `tbd_order_items` | Detalle de productos del pedido. | Se crea en `POST /orders` y `POST /cart/checkout`; se lee en `GET /orders/:id/detail`; se usa en devoluciones y cancelaciones. |
| 5 | `tb_carts` | Carrito activo por usuario. | `GET /cart`; `POST /cart/checkout`; creación implícita al agregar el primer artículo. |
| 6 | `tbd_carts_items` | Artículos del carrito. | `POST /cart/items`; `PATCH/DELETE /cart/items/:productId/:providerId`; `DELETE /cart`; `POST /cart/checkout`. |
| 7 | `tb_products` | Catálogo, precio y existencia. | `GET /products`; `GET /products/:id`; `GET /products/:id/detail`; `POST/PATCH/DELETE /products/:id`; descuento de stock al crear pedido. |
| 8 | `tbd_products_users` | Vendedores/proveedores de un producto. | `GET/POST /products/:id/sellers`; `DELETE /products/:id/sellers/:userId`; validación de proveedor en pedidos. |
| 9 | `tbd_products_users_providers` | Tabla de soporte para la relación producto-proveedor del modelo. | Sin endpoint directo; se conserva por compatibilidad con el modelo y para migraciones futuras. |
| 10 | `tbc_categories` | Categorías jerárquicas. | `GET /categories`; `GET /categories/:id`; `POST/PATCH/DELETE /categories/:id`. |
| 11 | `tbd_products_categories` | Relación producto-categoría. | Se escribe en `POST/PATCH /products`; se lee en `GET /products/:id/detail` y filtros de catálogo. |
| 12 | `tb_payment_methods` | Registro alterno de métodos de pago por pedido del modelo original. | Sin endpoint directo; la API usa `tb_payments` y `tbd_user_payment_methods`. Se conserva por compatibilidad. |
| 13 | `tb_payments` | Pago principal del pedido. | `GET/POST /payments`; `GET/PATCH /payments/:id`; `POST /orders/:id/payments`; consulta en `GET /orders/:id/detail`. |
| 14 | `tb_payment_transactions` | Eventos del pago (creación, captura, reembolso). | `GET /payments/:id/transactions`; se inserta en `POST/PATCH /payments` y en reembolsos. |
| 15 | `tb_refunds` | Reembolsos asociados a pagos. | `GET /payments/refunds`; `POST /payments/:id/refunds`; lectura en `GET /payments/:id`. |
| 16 | `tbc_payment_methods_types` | Catálogo de tipos de método de pago. | `GET /catalogs/payment-method-types`; `GET /catalogs/payment-method-types/:id`; `POST/PATCH/DELETE /catalogs/payment-method-types/:id`. |
| 17 | `tbd_user_payment_methods` | Métodos de pago guardados por usuario. | `GET/POST /payment-methods`; `GET/PATCH/DELETE /payment-methods/:id`. |
| 18 | `tb_shipments` | Envío del pedido. | `GET/POST /shipments`; `GET/PATCH/DELETE /shipments/:id`; creación automática en pedidos con `address_id`. |
| 19 | `tb_returns` | Devolución solicitada por el comprador. | `GET/POST /returns`; `GET/PATCH/DELETE /returns/:id`. |
| 20 | `tbd_return_items` | Detalle de artículos devueltos. | Se inserta en `POST /returns`; se lee en `GET /returns/:id`. |
| 21 | `tb_cancellations` | Cancelación solicitada por el comprador. | `GET/POST /cancellations`; `GET/PATCH/DELETE /cancellations/:id`. |
| 22 | `tbd_cancellation_items` | Detalle de artículos cancelados. | Se inserta en `POST /cancellations`; se lee en `GET /cancellations/:id`. |
| 23 | `tb_user_addresses` | Espejo SQL del domicilio Mongo; llave numérica para envíos. | Se sincroniza desde `POST/PATCH/DELETE /users/:uid/addresses`; se valida al crear pedidos y envíos. |
| 24 | `tbd_address_components` | Componentes jerárquicos de una dirección del modelo. | Sin endpoint directo; estructura de soporte para direcciones detalladas. |
| 25 | `tb_logs` | Bitácora SQL de la API y de escrituras externas. | `GET /logs/sql`; `GET /logs`; `GET /logs/statistics`; `GET /logs/requests/:requestId`; escritura automática en cada operación auditada. |
| 26 | `tbd_users_wishlist_products` | Lista de deseos. | `GET/POST /wishlist`; `GET/DELETE /wishlist/:productId`. |

### Operaciones CRUD por tabla

| Tabla | Create | Read | Update | Delete lógico |
|---|:---:|:---:|:---:|:---:|
| `db_users` | ✅ | ✅ | ✅ | ✅ (`status=false`) |
| `tb_people` | ✅ | ✅ | ✅ | — |
| `tb_buyer_orders` | ✅ | ✅ | ✅ (estado) | Cancelación de negocio |
| `tbd_order_items` | ✅ | ✅ | — | — |
| `tb_carts` | ✅ | ✅ | ✅ | ✅ (vaciar) |
| `tbd_carts_items` | ✅ | ✅ | ✅ | ✅ |
| `tb_products` | ✅ | ✅ | ✅ | ✅ |
| `tbd_products_users` | ✅ | ✅ | — | ✅ |
| `tbd_products_users_providers` | — | — | — | — |
| `tbc_categories` | ✅ | ✅ | ✅ | ✅ |
| `tbd_products_categories` | ✅ | ✅ | ✅ | ✅ (reemplazo) |
| `tb_payment_methods` | — | — | — | — |
| `tb_payments` | ✅ | ✅ | ✅ | — (sin soft delete) |
| `tb_payment_transactions` | ✅ | ✅ | — | — |
| `tb_refunds` | ✅ | ✅ | ✅ | — |
| `tbc_payment_methods_types` | ✅ | ✅ | ✅ | ✅ |
| `tbd_user_payment_methods` | ✅ | ✅ | ✅ | ✅ |
| `tb_shipments` | ✅ | ✅ | ✅ | ✅ |
| `tb_returns` | ✅ | ✅ | ✅ | ✅ |
| `tbd_return_items` | ✅ | ✅ | — | — |
| `tb_cancellations` | ✅ | ✅ | ✅ | ✅ |
| `tbd_cancellation_items` | ✅ | ✅ | — | — |
| `tb_user_addresses` | ✅ (espejo) | ✅ | ✅ (espejo) | ✅ (espejo) |
| `tbd_address_components` | — | — | — | — |
| `tb_logs` | ✅ (automático) | ✅ | — | — (no se elimina) |
| `tbd_users_wishlist_products` | ✅ | ✅ | ✅ | ✅ |

> `tb_payments` no tiene columna `status`, por lo que no se expone un `DELETE` físico. Su ciclo de vida se controla con `payment_status` y con reembolsos.

## Colecciones MongoDB

| Colección | Datos | Endpoints |
|---|---|---|
| `col_users_adress` | Domicilios del usuario, incluido el predeterminado. | `GET/POST /users/:uid/addresses`; `GET/PATCH/DELETE /users/:uid/addresses/:id`. |
| `col_products_reviews` | Reseñas por producto y usuario, con compra verificada. | `GET/POST /products/:id/reviews`; `GET/PATCH/DELETE /products/:pid/reviews/:id`. |
| `col_shipment_tracking` | Un documento activo por pedido con `events[]` y `current_status`. | `GET/POST /orders/:oid/tracking`; `GET/PATCH/DELETE /orders/:oid/tracking/:id`. |
| `col_logs` | Bitácora NoSQL de operaciones de la API. | `GET /logs/nosql`; `GET /logs`; `GET /logs/statistics`; `GET /logs/requests/:requestId`; escritura automática. |

## Vistas de reporte (`sql/04_views.sql`)

| Vista | Contenido |
|---|---|
| `vw_catalogo_productos` | Producto con categorías y vendedores activos agregados. |
| `vw_resumen_pedidos` | Pedido con totales, comprador, vendedor, último pago y último envío. |
| `vw_ventas_por_vendedor` | Pedidos, piezas e ingresos entregados por vendedor. |
| `vw_productos_stock_bajo` | Productos activos con existencia ≤ 10. |
| `vw_valor_clientes` | Gasto, ticket promedio y segmento del comprador. |
| `vw_bitacora_sql` | Vista plana de `tb_logs` para reportes de auditoría. |

## Endpoints que combinan ambos motores

| Endpoint | PostgreSQL | MongoDB |
|---|---|---|
| `POST /orders` | Pedido, detalle y descuento de stock. | Seguimiento inicial en `col_shipment_tracking`. |
| `POST /cart/checkout` | Uno o más pedidos por vendedor. | Seguimiento de cada pedido. |
| `GET /orders/:id/detail` | Pedido, artículos, pagos y envíos. | Último seguimiento del pedido. |
| `GET /products/:id/detail` | Producto, categorías y vendedores. | Resumen de reseñas. |
| `GET /users/:id/profile` | Usuario y persona. | Domicilios del usuario. |
| `GET /logs` | Eventos de `tb_logs`. | Eventos de `col_logs`, unificados y paginados. |

## Vistas MongoDB (`mongodb/05_views.js`)

| Vista | Fuente | Uso |
|---|---|---|
| `vw_domicilios_por_usuario` | `col_users_adress` | Total de domicilios, predeterminados y ciudades por usuario. |
| `vw_resenas_por_producto` | `col_products_reviews` | Promedio, total y reseñas verificadas por producto. |
| `vw_seguimiento_actual` | `col_shipment_tracking` | Estado actual, transportista y último evento por pedido. |
| `vw_bitacora_por_rol` | `col_logs` | Conteo por rol, operación y resultado. |
| `vw_actividad_diaria` | `col_logs` | Actividad por fecha, colección y motor con errores/denegados. |

## Simulación masiva

La simulación cubre las 25 tablas de negocio y las cuatro colecciones mediante
los endpoints `/simulation/*`. Cada job registra en `tb_logs` y `col_logs`:

| Etapa | Tablas/colecciones | Endpoint |
|---|---|---|
| Usuarios | `db_users`, `tb_people` | `POST /simulation/users` |
| Productos y categorías | `tb_products`, `tbd_products_users`, `tbd_products_categories`, `tbc_categories` | `POST /simulation/products` |
| Pedidos y detalles | `tb_buyer_orders`, `tbd_order_items` | `POST /simulation/orders` |
| Domicilios | `col_users_adress`, `tb_user_addresses` | `POST /simulation/addresses` |
| Reseñas | `col_products_reviews` | `POST /simulation/reviews` |
| Seguimiento | `col_shipment_tracking` | `POST /simulation/shipment-tracking` |
| Coordinada | Todas las anteriores según cantidades | `POST /simulation/full` |

`GET /simulation/statistics` reporta conteos SQL/NoSQL y referencias huérfanas
entre motores.

## Cobertura GraphQL

| Operación | Motor | Regla |
|---|---|---|
| `getReviewsByProduct` | MongoDB (`col_products_reviews`) | Solo reseñas activas, filtro por calificación y paginación. |
| `addReview` | MongoDB + validación PostgreSQL | JWT de la API, `user_id` del claim `sub`, producto/usuario activos, una reseña activa por usuario/producto. |
| Auditoría | MongoDB (`col_logs`) | `engine: "graphql"`, actor, rol, `request_id`, resultado y error. |

## Roles técnicos de base de datos

| Motor | Cuenta/rol | Uso |
|---|---|---|
| PostgreSQL | `ecommerce_api` | API REST con privilegios de lectura/escritura sobre `ecommerce`. |
| PostgreSQL | `graphql_reader` | Solo lectura para validar referencias desde GraphQL (`sql/05_graphql_reader.sql`). |
| PostgreSQL | `ecommerce_readonly` | Reportes y consultas de solo lectura. |
| MongoDB | `api_ecommerce` (`readWrite`) | API REST. |
| MongoDB | `graphql_ecommerce` (`graphqlReviewsWriter`) | GraphQL: reseñas y `col_logs`. |
| MongoDB | `reports_ecommerce` (`ecommerceReadOnly`) | Reportes. |

## Trazabilidad de la evidencia

| Requisito | Dónde se verifica |
|---|---|
| Matriz de tablas y colecciones | Este documento. |
| Casos AU/SQL/NS/INT/GQL/SIM/LOG/VAL/VPS | `tests/cases.md`. |
| Resultados automatizados | `tests/results/*.json`. |
| Correlación de una escritura híbrida | `GET /logs/requests/{requestId}`. |
| Persistencia tras reinicio | `docs/despliegue-vps.md`, sección VPS-02. |
