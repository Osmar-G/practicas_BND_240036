'use strict';

/**
 * Metadatos de las tablas expuestas por la API.
 * La lista de tablas/columnas se genera desde el modelo real (data/tables.json)
 * y aqui se agrega la politica de acceso, busqueda y borrado logico.
 */
const generated = require('./registry.generated');

const READONLY_SYSTEM_COLUMNS = new Set(['creation_date']);

const TABLE_LABELS = {
  db_users: 'Usuario',
  tb_people: 'Persona',
  tb_buyer_orders: 'Pedido',
  tbd_order_items: 'Detalle de pedido',
  tb_carts: 'Carrito',
  tbd_carts_items: 'Detalle de carrito',
  tb_products: 'Producto',
  tbc_categories: 'Categoria',
  tbd_products_categories: 'Producto-Categoria',
  tbd_products_users: 'Producto-Vendedor',
  tbd_products_users_providers: 'Producto-Proveedor',
  tbd_users_wishlist_products: 'Lista de deseos',
  tb_payments: 'Pago',
  tb_payment_methods: 'Metodo de pago del pedido',
  tb_payment_transactions: 'Transaccion de pago',
  tbc_payment_methods_types: 'Tipo de metodo de pago',
  tbd_user_payment_methods: 'Metodo de pago del usuario',
  tb_shipments: 'Envio',
  tb_returns: 'Devolucion',
  tbd_return_items: 'Detalle de devolucion',
  tb_cancellations: 'Cancelacion',
  tbd_cancellation_items: 'Detalle de cancelacion',
  tb_refunds: 'Reembolso',
  tb_user_addresses: 'Domicilio (SQL)',
  tbd_address_components: 'Componente de domicilio',
  tb_logs: 'Bitacora SQL'
};

const FILTERABLE = {
  db_users: ['ID', 'email', 'nick', 'role', 'status'],
  tb_people: ['person_ID', 'user_ID', 'given_names', 'family_names', 'status'],
  tb_buyer_orders: ['ID', 'buyer_ID', 'seller_ID', 'fulfillment_status', 'status', 'creation_date'],
  tbd_order_items: ['ID', 'seller_order_ID', 'product_ID', 'provider_ID'],
  tb_carts: ['ID', 'user_ID', 'status'],
  tbd_carts_items: ['cart_ID', 'provider_ID', 'product_ID'],
  tb_products: ['ID', 'SKU', 'name', 'current_price', 'current_stock', 'status', 'creation_date'],
  tbc_categories: ['ID', 'name', 'sup_id_category', 'status'],
  tbd_products_categories: ['product_Id', 'category_Id', 'status'],
  tbd_products_users: ['user_ID', 'product_ID', 'type_ownership', 'status'],
  tbd_products_users_providers: ['user_ID', 'product_ID', 'type_ownership', 'status'],
  tbd_users_wishlist_products: ['user_ID', 'product_ID', 'status'],
  tb_payments: ['ID', 'order_ID', 'payment_method', 'payment_status', 'creation_date'],
  tb_payment_methods: ['ID', 'order_ID', 'user_ID', 'payment_status', 'status'],
  tb_payment_transactions: ['ID', 'payment_ID', 'event_type', 'creation_date'],
  tbc_payment_methods_types: ['ID', 'code', 'status'],
  tbd_user_payment_methods: ['ID', 'user_ID', 'payment_method_type_ID', 'status'],
  tb_shipments: ['ID', 'buyer_order_ID', 'shipment_status', 'status', 'creation_date'],
  tb_returns: ['ID', 'buyer_order_ID', 'order_item_ID', 'user_ID', 'return_status', 'status'],
  tbd_return_items: ['ID', 'return_ID', 'order_item_ID', 'status'],
  tb_cancellations: ['ID', 'buyer_order_ID', 'user_ID', 'cancellation_status', 'status'],
  tbd_cancellation_items: ['ID', 'cancellation_ID', 'order_item_ID', 'status'],
  tb_refunds: ['ID', 'payment_ID', 'cancellation_ID', 'return_ID', 'refund_status', 'status'],
  tb_user_addresses: ['ID', 'user_ID', 'address_label', 'is_default', 'status'],
  tbd_address_components: ['ID', 'address_ID', 'component_type', 'status'],
  tb_logs: ['ID', 'table_name', 'table_operation', 'db_user', 'record_id', 'operation_date', 'request_id', 'actor_id', 'actor_role', 'outcome', 'http_status']
};

const SEARCHABLE = {
  db_users: ['email', 'nick'],
  tb_people: ['given_names', 'family_names', 'courtesy_title', 'phone'],
  tb_products: ['SKU', 'name', 'description'],
  tbc_categories: ['name', 'description'],
  tb_buyer_orders: ['fulfillment_status'],
  tb_logs: ['table_name', 'db_user', 'table_description', 'request_id', 'endpoint'],
  tb_payments: ['provider', 'provider_reference', 'payment_status'],
  tb_shipments: ['carrier', 'tracking_number', 'shipment_status'],
  tb_returns: ['return_reason', 'return_status'],
  tb_cancellations: ['cancellation_reason', 'cancellation_status'],
  tb_refunds: ['refund_reason', 'refund_status'],
  tb_user_addresses: ['address_label', 'recipient_name', 'recipient_phone', 'delivery_instructions']
};

const DEFAULT_ORDER = {
  db_users: ['ID', 'DESC'],
  tb_products: ['ID', 'DESC'],
  tb_buyer_orders: ['ID', 'DESC'],
  tb_logs: ['operation_date', 'DESC']
};

const tables = {};

for (const [name, meta] of Object.entries(generated)) {
  const columns = new Set(meta.columns);
  const protectedColumns = new Set([...meta.pk]);
  const writable = meta.columns.filter(
    (column) =>
      !protectedColumns.has(column) &&
      !READONLY_SYSTEM_COLUMNS.has(column) &&
      !['last_update', 'last_login'].includes(column)
  );

  tables[name] = {
    ...meta,
    label: TABLE_LABELS[name] || name,
    columns: meta.columns,
    columnSet: columns,
    writable,
    filterable: (FILTERABLE[name] || meta.columns).filter((c) => columns.has(c)),
    searchable: (SEARCHABLE[name] || []).filter((c) => columns.has(c)),
    defaultOrder: DEFAULT_ORDER[name] || [meta.pk[0], 'DESC'],
    softDelete: columns.has('status') ? 'status' : null,
    audit: name !== 'tb_logs'
  };
}

function getTable(name) {
  const meta = tables[name];
  if (!meta) {
    const error = new Error(`Tabla no registrada en la API: ${name}`);
    error.status = 500;
    error.code = 'TABLE_NOT_REGISTERED';
    throw error;
  }
  return meta;
}

module.exports = { tables, getTable };
