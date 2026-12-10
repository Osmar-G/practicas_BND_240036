# Diccionario de datos · MongoDB (`ecommerce_nosql`)

Diccionario de las cuatro colecciones documentales. Los validadores
`$jsonSchema` están en `mongodb/02_collections_schemas.js`; los índices en
`mongodb/04_indexes.js`; las vistas en `mongodb/05_views.js`.

## `col_users_adress` — Domicilios

| Campo | Tipo BSON | Obligatorio | Descripción |
|---|---|:---:|---|
| `_id` | ObjectId | sí | Identificador del documento. |
| `user_id` | int/long/double | sí | `db_users.ID`; referencia al usuario SQL. |
| `sql_address_id` | int/long/double/null | no | Espejo en `tb_user_addresses.ID`. |
| `address_label` | string (≤80) | sí | Etiqueta: Casa, Oficina, etc. |
| `recipient_name` | string (≤200) | sí | Persona que recibe. |
| `recipient_phone` | string/null (≤30) | no | Teléfono de contacto. |
| `street` | string (≤200) | sí | Calle. |
| `exterior_number` | string/null (≤20) | no | Número exterior. |
| `interior_number` | string/null (≤20) | no | Número interior. |
| `neighborhood` | string/null (≤120) | no | Colonia. |
| `city` | string (≤120) | sí | Ciudad. |
| `state` | string (≤120) | sí | Estado. |
| `country` | string (≤3) | sí | Código de país (ISO-2/3). |
| `postal_code` | string (≤12) | sí | Código postal. |
| `references` | string/null (≤500) | no | Referencias. |
| `delivery_instructions` | string/null (≤500) | no | Indicaciones de entrega. |
| `latitude`, `longitude` | double/int/long/null | no | Coordenadas. |
| `is_default` | bool | no | Domicilio predeterminado. |
| `status` | `active` \| `inactive` | sí | Baja lógica. |
| `created_at`, `updated_at` | date | no | Marcas de tiempo. |
| `created_by` | int/long/double/null | no | Usuario que creó. |

Índices: `{user_id:1,status:1}`, `{user_id:1,is_default:-1}` y
`sql_address_id` (sparse).

## `col_products_reviews` — Reseñas

| Campo | Tipo BSON | Obligatorio | Descripción |
|---|---|:---:|---|
| `_id` | ObjectId | sí | Identificador. |
| `product_id` | int/long/double | sí | `tb_products.ID`. |
| `user_id` | int/long/double | sí | `db_users.ID` del autor. |
| `rating` | int/long/double (1–5) | sí | Calificación. |
| `title` | string/null (≤120) | no | Título. |
| `comment` | string/null (≤1000) | no | Comentario. |
| `verified_purchase` | bool | no | Compra verificada. |
| `status` | `active` \| `hidden` \| `removed` | sí | Moderación. |
| `created_at`, `updated_at` | date | sí / no | Fechas. |
| `updated_by` | int/long/double/null | no | Autor de la última edición. |

Índices: `{product_id:1,created_at:-1}`, `{user_id:1,created_at:-1}`,
`{product_id:1,rating:-1}` y el índice único parcial
`uq_review_active_user_product` sobre `{product_id:1,user_id:1}` para reseñas
`active`/`hidden`.

## `col_shipment_tracking` — Seguimiento

| Campo | Tipo BSON | Obligatorio | Descripción |
|---|---|:---:|---|
| `_id` | ObjectId | sí | Identificador. |
| `order_id` | int/long/double | sí | `tb_buyer_orders.ID`. |
| `shipment_id` | int/long/double/null | no | `tb_shipments.ID`. |
| `carrier` | string/null (≤120) | no | Transportista. |
| `tracking_number` | string/null (≤120) | no | Guía. |
| `current_status` | enum | sí | `PENDIENTE`, `PREPARANDO`, `EN_TRANSITO`, `ENTREGADO`, `FALLIDO`, `DEVUELTO`. |
| `events[]` | array (≥1) | sí | Historial de eventos. |
| `events[].status` | enum | sí | Estado del evento. |
| `events[].description` | string/null (≤500) | no | Descripción. |
| `events[].location` | string/null (≤200) | no | Ubicación. |
| `events[].occurred_at` | date | sí | Fecha del evento. |
| `events[].actor_id` | int/long/double/null | no | Actor. |
| `events[].actor_role` | string/null | no | Rol del actor. |
| `events[].created_at` | date | no | Registro del evento. |
| `status` | `active` \| `inactive` | sí | Estado del documento. |
| `created_at`, `updated_at` | date | sí / no | Fechas. |
| `created_by` | int/long/double/null | no | Usuario que creó. |

Índices: `{order_id:1,created_at:-1}`, `{order_id:1,status:1}`,
`{current_status:1,updated_at:-1}` y `tracking_number` (sparse).

## `col_logs` — Bitácora NoSQL

| Campo | Tipo | Descripción |
|---|---|---|
| `request_id` | string | Correlación con `tb_logs.request_id`. |
| `actor_id` | number/null | Usuario que ejecutó la operación. |
| `actor_role` | string/null | Rol funcional. |
| `engine` | string | `api`, `mongo`, `graphql` o `simulation`. |
| `source` | string | Módulo de origen (auth, orders, simulation...). |
| `collection` | string | Colección afectada. |
| `operation` | string | `Create`, `Read`, `Update`, `Delete`, `Login`, `Simulation`. |
| `record_id` | string/number/null | Identificador del documento. |
| `description` | string | Resumen legible. |
| `outcome` | string | `SUCCESS`, `DENIED`, `ERROR`. |
| `success` | bool | Resultado. |
| `http_status` | number/null | Código HTTP. |
| `duration_ms` | number/null | Duración. |
| `job_id` | string/null | Job de simulación. |
| `before`, `after` | object/null | Datos antes/después (sin secretos). |
| `occurred_at` | date | Fecha del evento. |

Índices: `{request_id:1,occurred_at:-1}`, `{actor_role:1,operation:1,occurred_at:-1}`,
`{collection:1,operation:1,occurred_at:-1}`, `{outcome:1,occurred_at:-1}`,
`{job_id:1,occurred_at:-1}` (sparse) y `{occurred_at:-1}`.

## Vistas MongoDB

| Vista | Fuente | Salida |
|---|---|---|
| `vw_domicilios_por_usuario` | `col_users_adress` | Total, predeterminados, ciudades y última actualización por usuario. |
| `vw_resenas_por_producto` | `col_products_reviews` | Promedio, total y verificadas por producto. |
| `vw_seguimiento_actual` | `col_shipment_tracking` | Estado actual, transportista y último evento por pedido. |
| `vw_bitacora_por_rol` | `col_logs` | Conteo por rol, operación y resultado. |
| `vw_actividad_diaria` | `col_logs` | Actividad por fecha, colección y motor. |

## Referencias cruzadas

| Colección | Campo | Tabla SQL |
|---|---|---|
| `col_users_adress` | `user_id` | `db_users.ID` |
| `col_users_adress` | `sql_address_id` | `tb_user_addresses.ID` |
| `col_products_reviews` | `product_id` | `tb_products.ID` |
| `col_products_reviews` | `user_id` | `db_users.ID` |
| `col_shipment_tracking` | `order_id` | `tb_buyer_orders.ID` |
| `col_shipment_tracking` | `shipment_id` | `tb_shipments.ID` |

La verificación de referencias huérfanas se ejecuta con
`GET /api/v1/simulation/statistics` (`invalid_references`) y con
`mongodb/07_verify.js`.
