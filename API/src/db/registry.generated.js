// ARCHIVO GENERADO por scripts/build-schema.js a partir de data/tables.json.
// No editar a mano: vuelve a ejecutar el generador si cambia el modelo.
module.exports = {
  "db_users": {
    "table": "db_users",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "email",
      "nick",
      "password",
      "creation_date",
      "last_update",
      "last_login",
      "status",
      "role"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_buyer_orders": {
    "table": "tb_buyer_orders",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "seller_ID",
      "buyer_ID",
      "subtotal",
      "shipping_cost",
      "fulfillment_status",
      "status",
      "creation_date",
      "last_update",
      "idempotency_key"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_cancellations": {
    "table": "tb_cancellations",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "buyer_order_ID",
      "user_ID",
      "cancellation_reason",
      "cancellation_status",
      "requested_date",
      "resolved_date",
      "resolution_notes",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_carts": {
    "table": "tb_carts",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "user_ID",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_logs": {
    "table": "tb_logs",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "table_name",
      "table_operation",
      "db_user",
      "record_id",
      "operation_date",
      "table_description",
      "operation_status",
      "request_id",
      "actor_id",
      "actor_role",
      "endpoint",
      "method",
      "outcome",
      "http_status",
      "duration_ms",
      "source",
      "ip",
      "before_data",
      "after_data"
    ],
    "autoIncrement": true,
    "hasStatus": false
  },
  "tb_payment_methods": {
    "table": "tb_payment_methods",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "order_ID",
      "user_ID",
      "payment_method_type_ID",
      "payment_reference",
      "amount",
      "currency",
      "payment_status",
      "payment_date",
      "notes",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_payment_transactions": {
    "table": "tb_payment_transactions",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "payment_ID",
      "event_type",
      "amount",
      "event_reference",
      "remarks",
      "creation_date"
    ],
    "autoIncrement": true,
    "hasStatus": false
  },
  "tb_payments": {
    "table": "tb_payments",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "order_ID",
      "amount",
      "currency",
      "payment_method",
      "provider",
      "provider_reference",
      "payment_status",
      "creation_date",
      "paid_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": false
  },
  "tb_people": {
    "table": "tb_people",
    "pk": [
      "person_ID"
    ],
    "columns": [
      "person_ID",
      "user_ID",
      "courtesy_title",
      "given_names",
      "family_names",
      "birth_date",
      "gender",
      "country_code",
      "phone",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_products": {
    "table": "tb_products",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "SKU",
      "name",
      "description",
      "current_price",
      "current_stock",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_refunds": {
    "table": "tb_refunds",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "payment_ID",
      "cancellation_ID",
      "return_ID",
      "amount",
      "currency",
      "refund_reason",
      "refund_status",
      "provider_reference",
      "requested_date",
      "processed_date",
      "resolution_notes",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_returns": {
    "table": "tb_returns",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "buyer_order_ID",
      "order_item_ID",
      "user_ID",
      "quantity",
      "return_reason",
      "return_status",
      "requested_date",
      "received_date",
      "resolved_date",
      "resolution_notes",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_shipments": {
    "table": "tb_shipments",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "buyer_order_ID",
      "address_ID",
      "carrier",
      "tracking_number",
      "shipping_cost",
      "shipment_status",
      "shipped_date",
      "estimated_delivery_date",
      "delivered_date",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tb_user_addresses": {
    "table": "tb_user_addresses",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "user_ID",
      "address_label",
      "recipient_name",
      "recipient_phone",
      "delivery_instructions",
      "latitude",
      "longitude",
      "is_default",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbc_categories": {
    "table": "tbc_categories",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "name",
      "description",
      "sup_id_category",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbc_payment_methods_types": {
    "table": "tbc_payment_methods_types",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "code",
      "description",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbd_address_components": {
    "table": "tbd_address_components",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "address_ID",
      "value",
      "component_type",
      "status",
      "address_sup_ID",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbd_cancellation_items": {
    "table": "tbd_cancellation_items",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "cancellation_ID",
      "order_item_ID",
      "quantity",
      "unit_amount",
      "item_reason",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbd_carts_items": {
    "table": "tbd_carts_items",
    "pk": [
      "cart_ID",
      "provider_ID",
      "product_ID"
    ],
    "columns": [
      "cart_ID",
      "provider_ID",
      "product_ID",
      "quantity",
      "creation_date"
    ],
    "autoIncrement": false,
    "hasStatus": false
  },
  "tbd_order_items": {
    "table": "tbd_order_items",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "seller_order_ID",
      "product_ID",
      "provider_ID",
      "product_name",
      "quantity",
      "unit_price",
      "subtotal",
      "creation_date"
    ],
    "autoIncrement": true,
    "hasStatus": false
  },
  "tbd_products_categories": {
    "table": "tbd_products_categories",
    "pk": [
      "category_Id",
      "product_Id"
    ],
    "columns": [
      "product_Id",
      "category_Id",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": false,
    "hasStatus": true
  },
  "tbd_products_users": {
    "table": "tbd_products_users",
    "pk": [
      "user_ID",
      "product_ID"
    ],
    "columns": [
      "user_ID",
      "product_ID",
      "type_ownership",
      "status",
      "avalaible_date",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": false,
    "hasStatus": true
  },
  "tbd_products_users_providers": {
    "table": "tbd_products_users_providers",
    "pk": [
      "user_ID",
      "product_ID"
    ],
    "columns": [
      "user_ID",
      "product_ID",
      "type_ownership",
      "status",
      "avalaible_date",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": false,
    "hasStatus": true
  },
  "tbd_return_items": {
    "table": "tbd_return_items",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "return_ID",
      "order_item_ID",
      "quantity",
      "unit_amount",
      "item_reason",
      "item_condition",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbd_user_payment_methods": {
    "table": "tbd_user_payment_methods",
    "pk": [
      "ID"
    ],
    "columns": [
      "ID",
      "user_ID",
      "payment_method_type_ID",
      "provider",
      "provider_method_ref",
      "label",
      "last_four",
      "is_default",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": true,
    "hasStatus": true
  },
  "tbd_users_wishlist_products": {
    "table": "tbd_users_wishlist_products",
    "pk": [
      "user_ID",
      "product_ID"
    ],
    "columns": [
      "user_ID",
      "product_ID",
      "status",
      "creation_date",
      "last_update"
    ],
    "autoIncrement": false,
    "hasStatus": true
  }
};
