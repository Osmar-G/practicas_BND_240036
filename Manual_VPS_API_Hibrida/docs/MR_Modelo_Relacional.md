# Modelo relacional (MR) · 26 tablas

Diagrama Entidad-Relación del esquema `ecommerce` desplegado en PostgreSQL.
Las llaves primarias son `ID` (o `person_ID`) y las relaciones se implementan
con llaves foráneas y tablas puente. El script que crea este modelo es
`sql/00_schema_postgresql.sql`; la migración de la API es
`sql/01_api_migration.sql`.

```mermaid
erDiagram
  db_users ||--o| tb_people : "tiene"
  db_users ||--o{ tbd_users_wishlist_products : "desea"
  db_users ||--o{ tbd_user_payment_methods : "guarda"
  db_users ||--o{ tb_user_addresses : "espejo de domicilios"
  db_users ||--o{ tb_carts : "posee"
  db_users ||--o{ tb_buyer_orders : "compra"
  db_users ||--o{ tbd_products_users : "vende"
  db_users ||--o{ tb_cancellations : "solicita"
  db_users ||--o{ tb_returns : "solicita"
  tb_carts ||--o{ tbd_carts_items : "contiene"
  tb_products ||--o{ tbd_carts_items : "se agrega"
  tb_products ||--o{ tbd_products_users : "tiene vendedor"
  tb_products ||--o{ tbd_products_categories : "pertenece"
  tbc_categories ||--o{ tbc_categories : "subcategoría"
  tbc_categories ||--o{ tbd_products_categories : "clasifica"
  tb_products ||--o{ tbd_order_items : "se pide"
  tb_buyer_orders ||--o{ tbd_order_items : "detalla"
  tb_buyer_orders ||--o{ tb_shipments : "se envía"
  tb_user_addresses ||--o{ tb_shipments : "destino"
  tb_buyer_orders ||--o{ tb_payments : "se paga"
  tb_payments ||--o{ tb_payment_transactions : "registra"
  tb_payments ||--o{ tb_refunds : "reembolsa"
  tb_buyer_orders ||--o{ tb_cancellations : "cancela"
  tb_cancellations ||--o{ tbd_cancellation_items : "detalla"
  tb_buyer_orders ||--o{ tb_returns : "devuelve"
  tb_returns ||--o{ tbd_return_items : "detalla"
  tbd_order_items ||--o{ tbd_return_items : "referencia"
  tbd_order_items ||--o{ tbd_cancellation_items : "referencia"
  tbc_payment_methods_types ||--o{ tbd_user_payment_methods : "tipo"
  tbc_payment_methods_types ||--o{ tb_payment_methods : "tipo"

  db_users {
    int ID PK
    varchar email UK
    varchar nick UK
    varchar password
    varchar role
    boolean status
    timestamp creation_date
  }
  tb_people {
    bigint person_ID PK
    int user_ID FK
    varchar given_names
    varchar family_names
    date birth_date
  }
  tb_products {
    int ID PK
    varchar SKU UK
    varchar name
    numeric current_price
    int current_stock
    boolean status
  }
  tbc_categories {
    int ID PK
    varchar name
    int sup_id_category FK
    boolean status
  }
  tb_buyer_orders {
    int ID PK
    int seller_ID FK
    int buyer_ID FK
    numeric subtotal
    numeric shipping_cost
    varchar fulfillment_status
    varchar idempotency_key
  }
  tbd_order_items {
    int ID PK
    int seller_order_ID FK
    int product_ID FK
    int provider_ID FK
    int quantity
    numeric unit_price
  }
  tb_carts {
    int ID PK
    int user_ID FK
    boolean status
  }
  tbd_carts_items {
    int cart_ID PK
    int provider_ID PK
    int product_ID PK
    int quantity
  }
  tbd_products_users {
    int user_ID PK
    int product_ID PK
    varchar type_ownership
    boolean status
  }
  tbd_products_categories {
    int product_Id PK
    int category_Id PK
    boolean status
  }
  tb_user_addresses {
    bigint ID PK
    int user_ID FK
    varchar address_label
    boolean is_default
    boolean status
  }
  tb_shipments {
    int ID PK
    int buyer_order_ID FK
    bigint address_ID FK
    varchar carrier
    varchar shipment_status
  }
  tb_payments {
    int ID PK
    int order_ID FK
    numeric amount
    varchar payment_status
  }
  tb_payment_transactions {
    int ID PK
    int payment_ID FK
    varchar event_type
    numeric amount
  }
  tb_refunds {
    int ID PK
    int payment_ID FK
    int cancellation_ID FK
    int return_ID FK
    numeric amount
    varchar refund_status
  }
  tb_payment_methods {
    int ID PK
    int order_ID FK
    int user_ID FK
    int payment_method_type_ID FK
    numeric amount
  }
  tbc_payment_methods_types {
    int ID PK
    varchar code UK
    text description
  }
  tbd_user_payment_methods {
    bigint ID PK
    int user_ID FK
    int payment_method_type_ID FK
    varchar provider
    varchar last_four
  }
  tb_returns {
    int ID PK
    int buyer_order_ID FK
    int order_item_ID FK
    int user_ID FK
    varchar return_status
  }
  tbd_return_items {
    int ID PK
    int return_ID FK
    int order_item_ID FK
    int quantity
  }
  tb_cancellations {
    int ID PK
    int buyer_order_ID FK
    int user_ID FK
    varchar cancellation_status
  }
  tbd_cancellation_items {
    int ID PK
    int cancellation_ID FK
    int order_item_ID FK
    int quantity
  }
  tbd_address_components {
    bigint ID PK
    bigint address_ID FK
    varchar component_type
    varchar value
  }
  tbd_users_wishlist_products {
    int user_ID PK
    int product_ID PK
    boolean status
  }
  tbd_products_users_providers {
    int user_ID PK
    int product_ID PK
    varchar type_ownership
  }
  tb_logs {
    int ID PK
    varchar table_name
    varchar table_operation
    varchar db_user
    int record_id
    timestamp operation_date
  }
```

## Notas del modelo

- `db_users.role` almacena los seis roles autenticados; `not_registered` es un
  visitante lógico que no se persiste.
- `tb_buyer_orders` recibe `buyer_ID` e `idempotency_key` con la migración
  `01_api_migration.sql`.
- `tb_logs.table_operation` solo admite `Create`, `Read`, `Update`, `Delete`.
- Las tablas `tbd_products_users_providers`, `tb_payment_methods` y
  `tbd_address_components` se conservan por compatibilidad con el modelo de la
  Unidad 1; su uso está documentado en [cobertura.md](cobertura.md).
