# Diccionario de datos · PostgreSQL (`ecommerce`)

Diccionario del esquema relacional desplegado. Las definiciones provienen de
`sql/00_schema_postgresql.sql` y de la migración `sql/01_api_migration.sql`.
Tipos abreviados: `int` = `integer`, `bigint`, `varchar(n)`, `numeric(p,s)`,
`bool` = `boolean`, `ts` = `timestamp without time zone`.

## Tablas

| # | Tabla | Llave primaria | Llaves foráneas | Columnas | Propósito |
|---|---|---|---|---|---|
| 1 | `db_users` | `ID` | — | `ID`, `email` (UK), `nick` (UK), `password`, `role`*, `creation_date`, `last_update`, `last_login`, `status` | Cuenta, credenciales y rol. |
| 2 | `tb_people` | `person_ID` | `user_ID → db_users` | `person_ID`, `user_ID`, `courtesy_title`, `given_names`, `family_names`, `birth_date`, `gender`, `country_code`, `phone`, `status`, `creation_date`, `last_update` | Datos personales. |
| 3 | `tb_buyer_orders` | `ID` | `seller_ID → db_users`, `buyer_ID* → db_users` | `ID`, `seller_ID`, `buyer_ID`*, `subtotal`, `shipping_cost`, `fulfillment_status`, `idempotency_key`*, `status`, `creation_date`, `last_update` | Cabecera de pedido por vendedor. |
| 4 | `tbd_order_items` | `ID` | `seller_order_ID → tb_buyer_orders`, (`provider_ID`,`product_ID`) → `tbd_products_users` | `ID`, `seller_order_ID`, `product_ID`, `provider_ID`, `product_name`, `quantity`, `unit_price`, `subtotal`, `creation_date` | Detalle del pedido. |
| 5 | `tb_carts` | `ID` | `user_ID → db_users` | `ID`, `user_ID`, `status`, `creation_date`, `last_update` | Carrito activo. |
| 6 | `tbd_carts_items` | (`cart_ID`,`provider_ID`,`product_ID`) | `cart_ID → tb_carts`, (`provider_ID`,`product_ID`) → `tbd_products_users` | `cart_ID`, `provider_ID`, `product_ID`, `quantity`, `creation_date` | Artículos del carrito. |
| 7 | `tb_products` | `ID` | — | `ID`, `SKU` (UK), `name`, `description`, `current_price`, `current_stock`, `status`, `creation_date`, `last_update` | Catálogo. |
| 8 | `tbd_products_users` | (`user_ID`,`product_ID`) | `user_ID → db_users`, `product_ID → tb_products` | `user_ID`, `product_ID`, `type_ownership`, `status`, `avalaible_date`, `creation_date`, `last_update` | Vendedores/proveedores del producto. |
| 9 | `tbd_products_users_providers` | (`user_ID`,`product_ID`) | `user_ID → db_users`, `product_ID → tb_products` | `user_ID`, `product_ID`, `type_ownership`, `status`, `avalaible_date`, `creation_date`, `last_update` | Soporte del modelo original. |
| 10 | `tbc_categories` | `ID` | `sup_id_category → tbc_categories` | `ID`, `name`, `description`, `sup_id_category`, `status`, `creation_date`, `last_update` | Categorías jerárquicas. |
| 11 | `tbd_products_categories` | (`product_Id`,`category_Id`) | `product_Id → tb_products`, `category_Id → tbc_categories` | `product_Id`, `category_Id`, `status`, `creation_date`, `last_update` | Relación producto-categoría. |
| 12 | `tb_payment_methods` | `ID` | `order_ID → tb_buyer_orders`, `user_ID → db_users`, `payment_method_type_ID → tbc_payment_methods_types` | `ID`, `order_ID`, `user_ID`, `payment_method_type_ID`, `payment_reference`, `amount`, `currency`, `payment_status`, `payment_date`, `notes`, `status`, `creation_date`, `last_update` | Métodos de pago por pedido (modelo original). |
| 13 | `tb_payments` | `ID` | `order_ID → tb_buyer_orders` | `ID`, `order_ID`, `amount`, `currency`, `payment_method`, `provider`, `provider_reference`, `payment_status`, `creation_date`, `paid_date`, `last_update` | Pago principal. |
| 14 | `tb_payment_transactions` | `ID` | `payment_ID → tb_payments` | `ID`, `payment_ID`, `event_type`, `amount`, `event_reference`, `remarks`, `creation_date` | Eventos del pago. |
| 15 | `tb_refunds` | `ID` | `payment_ID → tb_payments`, `cancellation_ID → tb_cancellations`, `return_ID → tb_returns` | `ID`, `payment_ID`, `cancellation_ID`, `return_ID`, `amount`, `currency`, `refund_reason`, `refund_status`, `provider_reference`, `requested_date`, `processed_date`, `resolution_notes`, `status`, `creation_date`, `last_update` | Reembolsos. |
| 16 | `tbc_payment_methods_types` | `ID` | — | `ID`, `code` (UK), `description`, `status`, `creation_date`, `last_update` | Catálogo de tipos de pago. |
| 17 | `tbd_user_payment_methods` | `ID` | `user_ID → db_users`, `payment_method_type_ID → tbc_payment_methods_types` | `ID`, `user_ID`, `payment_method_type_ID`, `provider`, `provider_method_ref`, `label`, `last_four`, `is_default`, `status`, `creation_date`, `last_update` | Métodos guardados por usuario. |
| 18 | `tb_shipments` | `ID` | `buyer_order_ID → tb_buyer_orders`, `address_ID → tb_user_addresses` | `ID`, `buyer_order_ID`, `address_ID`, `carrier`, `tracking_number`, `shipping_cost`, `shipment_status`, `shipped_date`, `estimated_delivery_date`, `delivered_date`, `status`, `creation_date`, `last_update` | Envío. |
| 19 | `tb_returns` | `ID` | `buyer_order_ID → tb_buyer_orders`, `order_item_ID → tbd_order_items`, `user_ID → db_users` | `ID`, `buyer_order_ID`, `order_item_ID`, `user_ID`, `quantity`, `return_reason`, `return_status`, `requested_date`, `received_date`, `resolved_date`, `resolution_notes`, `status`, `creation_date`, `last_update` | Devoluciones. |
| 20 | `tbd_return_items` | `ID` | `return_ID → tb_returns`, `order_item_ID → tbd_order_items` | `ID`, `return_ID`, `order_item_ID`, `quantity`, `unit_amount`, `item_reason`, `item_condition`, `status`, `creation_date`, `last_update` | Detalle de devolución. |
| 21 | `tb_cancellations` | `ID` | `buyer_order_ID → tb_buyer_orders`, `user_ID → db_users` | `ID`, `buyer_order_ID`, `user_ID`, `cancellation_reason`, `cancellation_status`, `requested_date`, `resolved_date`, `resolution_notes`, `status`, `creation_date`, `last_update` | Cancelaciones. |
| 22 | `tbd_cancellation_items` | `ID` | `cancellation_ID → tb_cancellations`, `order_item_ID → tbd_order_items` | `ID`, `cancellation_ID`, `order_item_ID`, `quantity`, `unit_amount`, `item_reason`, `status`, `creation_date`, `last_update` | Detalle de cancelación. |
| 23 | `tb_user_addresses` | `ID` | `user_ID → db_users` | `ID`, `user_ID`, `address_label`, `recipient_name`, `recipient_phone`, `delivery_instructions`, `latitude`, `longitude`, `is_default`, `status`, `creation_date`, `last_update` | Espejo SQL del domicilio Mongo. |
| 24 | `tbd_address_components` | `ID` | `address_ID → tb_user_addresses`, (`address_ID`,`address_sup_ID`) → `tbd_address_components` | `ID`, `address_ID`, `value`, `component_type`, `status`, `address_sup_ID`, `creation_date`, `last_update` | Componentes jerárquicos de dirección. |
| 25 | `tb_logs` | `ID` | — | `ID`, `table_name`, `table_operation`, `db_user`, `record_id`, `operation_date`, `table_description`, `operation_status`, `request_id`*, `actor_id`*, `actor_role`*, `endpoint`*, `method`*, `outcome`*, `http_status`*, `duration_ms`*, `source`*, `ip`*, `before_data`*, `after_data`* | Bitácora SQL. |
| 26 | `tbd_users_wishlist_products` | (`user_ID`,`product_ID`) | `user_ID → db_users`, `product_ID → tb_products` | `user_ID`, `product_ID`, `status`, `creation_date`, `last_update` | Lista de deseos. |

`*` Columnas agregadas por `sql/01_api_migration.sql`.

## Dominios y restricciones

| Columna | Valores permitidos |
|---|---|
| `db_users.role` | `superadmin`, `admin`, `seller`, `buyer`, `support`, `common` |
| `tb_buyer_orders.fulfillment_status` | `Pending`, `Accepted`, `Preparing`, `Sent`, `Delivered`, `Canceled`, `Returned` |
| `tb_payments.payment_method` | `Card`, `SPEI`, `Transfer`, `Cash` |
| `tb_payments.payment_status` | `Pending`, `Authorized`, `Paid`, `Failed`, `Refunded`, `PartiallyRefunded` |
| `tb_payment_transactions.event_type` | `Created`, `Authorized`, `Captured`, `Failed`, `Refunded`, `PartiallyRefunded` |
| `tb_shipments.shipment_status` | `Pending`, `Preparing`, `Shipped`, `InTransit`, `Delivered`, `Failed`, `Returned` |
| `tb_returns.return_status` | `Requested`, `Authorized`, `Rejected`, `InTransit`, `Received`, `Inspected`, `Completed` |
| `tb_cancellations.cancellation_status` | `Requested`, `Approved`, `Rejected`, `Completed` |
| `tb_refunds.refund_status` | `Requested`, `Approved`, `Processing`, `Completed`, `Rejected`, `Failed` |
| `tb_logs.table_operation` | `Create`, `Read`, `Update`, `Delete` |
| `tb_people.gender` | `hombre`, `mujer`, `Prefiero no decirlo` |
| `tbd_products_users.type_ownership` | `Owner`, `Reseller`, `Distributor` |
| `tbd_return_items.item_condition` | `Unknown`, `New`, `Opened`, `Damaged` |

## Índices y garantías relevantes

- `uq_buyer_orders_idempotency`: índice único parcial sobre
  `tb_buyer_orders.idempotency_key` (evita pedidos duplicados).
- `uq_user_addresses_default`: un solo domicilio predeterminado activo por
  usuario en `tb_user_addresses`.
- Índices de bitácora: `request_id`, `actor_id`, `table_name`, `outcome` y
  `operation_date`.
- Índices de consulta: producto por estado, pedido por comprador/vendedor,
  pago por pedido/estado, envío/devolución/cancelación por pedido.

## Vistas SQL (`sql/04_views.sql`)

| Vista | Contenido |
|---|---|
| `vw_catalogo_productos` | Producto con categorías y vendedores activos. |
| `vw_resumen_pedidos` | Pedido con totales, comprador, vendedor, último pago y envío. |
| `vw_ventas_por_vendedor` | Pedidos, piezas e ingresos entregados. |
| `vw_productos_stock_bajo` | Productos activos con existencia ≤ 10. |
| `vw_valor_clientes` | Gasto, ticket promedio y segmento. |
| `vw_bitacora_sql` | Vista plana de `tb_logs`. |
