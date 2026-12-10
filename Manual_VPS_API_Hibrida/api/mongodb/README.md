# MongoDB · scripts de la Unidad 2 conservados

Scripts reproducibles para la base `ecommerce_nosql`. No crean una base
nueva: actualizan la que ya existe en el VPS (MongoDB con `--auth`).

## Orden de ejecución

```bash
# 1. Usuarios y roles tecnicos (como administrador)
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  < mongodb/01_users_roles.js

# 2. Colecciones y validadores
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  ecommerce_nosql < mongodb/02_collections_schemas.js

# 3. Indices
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  ecommerce_nosql < mongodb/04_indexes.js

# 4. Cinco vistas
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  ecommerce_nosql < mongodb/05_views.js

# 5. Verificacion
docker exec -i mongodb mongosh -u <root> -p <clave> --authenticationDatabase admin \
  ecommerce_nosql < mongodb/07_verify.js
```

En Windows, sin Docker, con `mongosh` instalado:

```powershell
mongosh "mongodb://usuario:clave@host:40459/ecommerce_nosql?authSource=admin" --file mongodb/05_views.js
```

## Archivos

| Archivo | Contenido |
|---|---|
| `01_users_roles.js` | Rol `ecommerceReadOnly`, `graphqlReviewsWriter` y usuarios técnicos de mínimo privilegio. |
| `02_collections_schemas.js` | Validadores `$jsonSchema` de domicilios, reseñas y seguimiento; `col_logs` flexible. |
| `03_seed_data.js` | Documentos de demostración; solo inserta si recibe IDs reales de PostgreSQL. |
| `04_indexes.js` | Índices de consulta, bitácora y unicidad de reseña activa. |
| `05_views.js` | Cinco vistas de reporte (ver abajo). |
| `06_tests_crud.js` | Caso CRUD con evidencia en `col_logs`; limpia el documento de prueba. |
| `07_verify.js` | Conteos, vistas, índices e integridad básica. |

## Vistas

| Vista | Fuente | Uso |
|---|---|---|
| `vw_domicilios_por_usuario` | `col_users_adress` | Total de domicilios, predeterminado y ciudades por usuario. |
| `vw_resenas_por_producto` | `col_products_reviews` | Promedio, total y reseñas verificadas por producto. |
| `vw_seguimiento_actual` | `col_shipment_tracking` | Estado actual, transportista y último evento por pedido. |
| `vw_bitacora_por_rol` | `col_logs` | Conteo por rol, operación y resultado. |
| `vw_actividad_diaria` | `col_logs` | Actividad por fecha, colección y motor con errores/denegados. |

> Las cinco vistas son equivalentes funcionales de las de la Unidad 2. Se
> recrean con `createView` y se validan con `07_verify.js`; la API las consume
> de forma indirecta mediante agregaciones equivalentes en `/simulation/statistics`
> y `/logs/statistics`.

## Referencias entre motores

MongoDB no tiene llaves foráneas hacia PostgreSQL. La integridad se valida en
la capa de servicios:

- `user_id` → `db_users.ID`
- `product_id` → `tb_products.ID`
- `order_id` → `tb_buyer_orders.ID`
- `shipment_id` → `tb_shipments.ID` (opcional)
- `sql_address_id` → `tb_user_addresses.ID` (espejo)

`GET /api/v1/simulation/statistics` reporta `invalid_references` y
`npm run check:connections` valida el estado de ambos motores.
