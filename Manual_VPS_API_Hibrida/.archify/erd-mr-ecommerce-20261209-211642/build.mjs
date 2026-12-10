// Genera candidate.json del ERD de 26 tablas a partir de una especificacion compacta.
import { writeFileSync } from 'node:fs';

const T = [];
function t(id, tag, row, col, cols) {
  T.push({ id, label: id, tag, row, col, cols });
}

// Definicion de columnas: [name, type, key?, references?]
// Cuentas (col 0)
t('db_users', 'Cuentas', 0, 0, [
  ['ID', 'integer', 'pk'],
  ['email', 'varchar(100)', 'uk'],
  ['nick', 'varchar(50)', 'uk'],
  ['password', 'varchar(255)'],
  ['role', 'varchar(20)'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp'],
  ['last_login', 'timestamp'],
  ['status', 'boolean']
]);
t('tb_people', 'Cuentas', 1, 0, [
  ['person_ID', 'bigint', 'pk'],
  ['user_ID', 'integer', ['uk', 'fk'], 'db_users.ID'],
  ['courtesy_title', 'varchar(50)'],
  ['given_names', 'varchar(150)'],
  ['family_names', 'varchar(150)'],
  ['birth_date', 'date'],
  ['gender', 'varchar(29)'],
  ['country_code', 'char(2)'],
  ['phone', 'varchar(25)'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tb_user_addresses', 'Cuentas', 2, 0, [
  ['ID', 'bigint', 'pk'],
  ['user_ID', 'integer', 'fk', 'db_users.ID'],
  ['address_label', 'varchar(100)'],
  ['recipient_name', 'varchar(150)'],
  ['recipient_phone', 'varchar(25)'],
  ['delivery_instructions', 'varchar(500)'],
  ['latitude', 'numeric(10,7)'],
  ['longitude', 'numeric(10,7)'],
  ['is_default', 'boolean'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_address_components', 'Cuentas', 3, 0, [
  ['ID', 'bigint', 'pk'],
  ['address_ID', 'bigint', 'fk', 'tb_user_addresses.ID'],
  ['value', 'varchar(255)'],
  ['component_type', 'varchar(50)'],
  ['status', 'boolean'],
  ['address_sup_ID', 'bigint', 'fk', 'tbd_address_components.ID'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_users_wishlist_products', 'Cuentas', 4, 0, [
  ['user_ID', 'integer', ['pk', 'fk'], 'db_users.ID'],
  ['product_ID', 'integer', ['pk', 'fk'], 'tb_products.ID'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);

// Catalogo (col 1)
t('tb_products', 'Catálogo', 0, 1, [
  ['ID', 'integer', 'pk'],
  ['SKU', 'varchar(50)', 'uk'],
  ['name', 'varchar(250)'],
  ['description', 'text'],
  ['current_price', 'numeric(10,2)'],
  ['current_stock', 'integer'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbc_categories', 'Catálogo', 1, 1, [
  ['ID', 'integer', 'pk'],
  ['name', 'varchar(120)', 'uk'],
  ['description', 'text'],
  ['sup_id_category', 'integer', 'fk', 'tbc_categories.ID'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_products_categories', 'Catálogo', 2, 1, [
  ['product_Id', 'integer', ['pk', 'fk'], 'tb_products.ID'],
  ['category_Id', 'integer', ['pk', 'fk'], 'tbc_categories.ID'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_products_users', 'Catálogo', 3, 1, [
  ['user_ID', 'integer', ['pk', 'fk'], 'db_users.ID'],
  ['product_ID', 'integer', ['pk', 'fk'], 'tb_products.ID'],
  ['type_ownership', 'varchar(21)'],
  ['status', 'boolean'],
  ['avalaible_date', 'timestamp'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_products_users_providers', 'Catálogo', 4, 1, [
  ['user_ID', 'integer', ['pk', 'fk'], 'db_users.ID'],
  ['product_ID', 'integer', ['pk', 'fk'], 'tb_products.ID'],
  ['type_ownership', 'varchar(21)'],
  ['status', 'boolean'],
  ['avalaible_date', 'timestamp'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);

// Pedidos y envios (col 2)
t('tb_buyer_orders', 'Pedidos y envíos', 0, 2, [
  ['ID', 'integer', 'pk'],
  ['seller_ID', 'integer', 'fk', 'db_users.ID'],
  ['buyer_ID', 'integer', 'fk', 'db_users.ID'],
  ['subtotal', 'numeric(12,2)'],
  ['shipping_cost', 'numeric(12,2)'],
  ['fulfillment_status', 'varchar(20)'],
  ['idempotency_key', 'varchar(100)', 'uk'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_order_items', 'Pedidos y envíos', 1, 2, [
  ['ID', 'integer', 'pk'],
  ['seller_order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['product_ID', 'integer', 'fk', 'tb_products.ID'],
  ['provider_ID', 'integer', 'fk', 'tbd_products_users.user_ID'],
  ['product_name', 'varchar(255)'],
  ['quantity', 'integer'],
  ['unit_price', 'numeric(12,2)'],
  ['subtotal', 'numeric(12,2)'],
  ['creation_date', 'timestamp']
]);
t('tb_carts', 'Pedidos y envíos', 2, 2, [
  ['ID', 'integer', 'pk'],
  ['user_ID', 'integer', ['uk', 'fk'], 'db_users.ID'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_carts_items', 'Pedidos y envíos', 3, 2, [
  ['cart_ID', 'integer', ['pk', 'fk'], 'tb_carts.ID'],
  ['provider_ID', 'integer', ['pk', 'fk'], 'tbd_products_users.user_ID'],
  ['product_ID', 'integer', ['pk', 'fk'], 'tb_products.ID'],
  ['quantity', 'integer'],
  ['creation_date', 'timestamp']
]);
t('tb_shipments', 'Pedidos y envíos', 4, 2, [
  ['ID', 'integer', 'pk'],
  ['buyer_order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['address_ID', 'bigint', 'fk', 'tb_user_addresses.ID'],
  ['carrier', 'varchar(100)'],
  ['tracking_number', 'varchar(150)'],
  ['shipping_cost', 'numeric(12,2)'],
  ['shipment_status', 'varchar(20)'],
  ['shipped_date', 'timestamp'],
  ['estimated_delivery_date', 'timestamp'],
  ['delivered_date', 'timestamp'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);

// Pagos (col 3)
t('tb_payments', 'Pagos', 0, 3, [
  ['ID', 'integer', 'pk'],
  ['order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['amount', 'numeric(12,2)'],
  ['currency', 'char(3)'],
  ['payment_method', 'varchar(20)'],
  ['provider', 'varchar(50)'],
  ['provider_reference', 'varchar(150)'],
  ['payment_status', 'varchar(27)'],
  ['creation_date', 'timestamp'],
  ['paid_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tb_payment_transactions', 'Pagos', 1, 3, [
  ['ID', 'integer', 'pk'],
  ['payment_ID', 'integer', 'fk', 'tb_payments.ID'],
  ['event_type', 'varchar(27)'],
  ['amount', 'numeric(12,2)'],
  ['event_reference', 'varchar(150)'],
  ['remarks', 'text'],
  ['creation_date', 'timestamp']
]);
t('tbc_payment_methods_types', 'Pagos', 2, 3, [
  ['ID', 'integer', 'pk'],
  ['code', 'varchar(30)', 'uk'],
  ['description', 'text'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_user_payment_methods', 'Pagos', 3, 3, [
  ['ID', 'bigint', 'pk'],
  ['user_ID', 'integer', 'fk', 'db_users.ID'],
  ['payment_method_type_ID', 'integer', 'fk', 'tbc_payment_methods_types.ID'],
  ['provider', 'varchar(60)'],
  ['provider_method_ref', 'varchar(255)'],
  ['label', 'varchar(100)'],
  ['last_four', 'char(4)'],
  ['is_default', 'boolean'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tb_payment_methods', 'Pagos', 4, 3, [
  ['ID', 'integer', 'pk'],
  ['order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['user_ID', 'integer', 'fk', 'db_users.ID'],
  ['payment_method_type_ID', 'integer', 'fk', 'tbc_payment_methods_types.ID'],
  ['payment_reference', 'varchar(150)'],
  ['amount', 'numeric(12,2)'],
  ['currency', 'char(3)'],
  ['payment_status', 'varchar(20)'],
  ['payment_date', 'timestamp'],
  ['notes', 'text'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tb_refunds', 'Pagos', 5, 3, [
  ['ID', 'integer', 'pk'],
  ['payment_ID', 'integer', 'fk', 'tb_payments.ID'],
  ['cancellation_ID', 'integer', 'fk', 'tb_cancellations.ID'],
  ['return_ID', 'integer', 'fk', 'tb_returns.ID'],
  ['amount', 'numeric(12,2)'],
  ['currency', 'char(3)'],
  ['refund_reason', 'varchar(500)'],
  ['refund_status', 'varchar(20)'],
  ['provider_reference', 'varchar(150)'],
  ['requested_date', 'timestamp'],
  ['processed_date', 'timestamp'],
  ['resolution_notes', 'text'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);

// Posventa (col 4)
t('tb_returns', 'Posventa', 0, 4, [
  ['ID', 'integer', 'pk'],
  ['buyer_order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['order_item_ID', 'integer', 'fk', 'tbd_order_items.ID'],
  ['user_ID', 'integer', 'fk', 'db_users.ID'],
  ['quantity', 'integer'],
  ['return_reason', 'varchar(500)'],
  ['return_status', 'varchar(20)'],
  ['requested_date', 'timestamp'],
  ['received_date', 'timestamp'],
  ['resolved_date', 'timestamp'],
  ['resolution_notes', 'text'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_return_items', 'Posventa', 1, 4, [
  ['ID', 'integer', 'pk'],
  ['return_ID', 'integer', 'fk', 'tb_returns.ID'],
  ['order_item_ID', 'integer', 'fk', 'tbd_order_items.ID'],
  ['quantity', 'integer'],
  ['unit_amount', 'numeric(12,2)'],
  ['item_reason', 'varchar(500)'],
  ['item_condition', 'varchar(20)'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tb_cancellations', 'Posventa', 2, 4, [
  ['ID', 'integer', 'pk'],
  ['buyer_order_ID', 'integer', 'fk', 'tb_buyer_orders.ID'],
  ['user_ID', 'integer', 'fk', 'db_users.ID'],
  ['cancellation_reason', 'varchar(500)'],
  ['cancellation_status', 'varchar(20)'],
  ['requested_date', 'timestamp'],
  ['resolved_date', 'timestamp'],
  ['resolution_notes', 'text'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);
t('tbd_cancellation_items', 'Posventa', 3, 4, [
  ['ID', 'integer', 'pk'],
  ['cancellation_ID', 'integer', 'fk', 'tb_cancellations.ID'],
  ['order_item_ID', 'integer', 'fk', 'tbd_order_items.ID'],
  ['quantity', 'integer'],
  ['unit_amount', 'numeric(12,2)'],
  ['item_reason', 'varchar(500)'],
  ['status', 'boolean'],
  ['creation_date', 'timestamp'],
  ['last_update', 'timestamp']
]);

// Auditoria (col 5)
t('tb_logs', 'Auditoría', 0, 5, [
  ['ID', 'integer', 'pk'],
  ['table_name', 'varchar(80)'],
  ['table_operation', 'varchar(20)'],
  ['db_user', 'varchar(80)'],
  ['record_id', 'integer'],
  ['operation_date', 'timestamp'],
  ['table_description', 'text'],
  ['operation_status', 'boolean'],
  ['request_id', 'varchar(100)'],
  ['actor_id', 'integer'],
  ['actor_role', 'varchar(20)'],
  ['endpoint', 'varchar(255)'],
  ['method', 'varchar(10)'],
  ['outcome', 'varchar(20)'],
  ['http_status', 'integer'],
  ['duration_ms', 'integer'],
  ['source', 'varchar(40)'],
  ['ip', 'varchar(64)'],
  ['before_data', 'jsonb'],
  ['after_data', 'jsonb']
]);

const entities = T.map(({ cols, ...rest }) => ({
  ...rest,
  attributes: cols.map(([name, type, key, references]) => {
    const a = { name, type };
    if (key) a.key = key;
    if (references) a.references = references;
    return a;
  })
}));

// Relaciones: [hijo, padre, fromCard?, toCard?, opcional?]
const R = [
  ['tb_people', 'db_users', 'one', 'one'],
  ['tb_buyer_orders', 'db_users', 'many', 'one'],
  ['tbd_order_items', 'tb_buyer_orders', 'many', 'one'],
  ['tbd_order_items', 'tb_products', 'many', 'one'],
  ['tbd_order_items', 'tbd_products_users', 'many', 'one'],
  ['tb_carts', 'db_users', 'one', 'one'],
  ['tbd_carts_items', 'tb_carts', 'many', 'one'],
  ['tbd_carts_items', 'tb_products', 'many', 'one'],
  ['tbd_carts_items', 'tbd_products_users', 'many', 'one'],
  ['tbd_products_users', 'db_users', 'many', 'one'],
  ['tbd_products_users', 'tb_products', 'many', 'one'],
  ['tbd_products_users_providers', 'db_users', 'many', 'one'],
  ['tbd_products_users_providers', 'tb_products', 'many', 'one'],
  ['tbd_products_categories', 'tb_products', 'many', 'one'],
  ['tbd_products_categories', 'tbc_categories', 'many', 'one'],
  ['tb_payment_methods', 'tb_buyer_orders', 'many', 'one'],
  ['tb_payment_methods', 'db_users', 'many', 'one'],
  ['tb_payment_methods', 'tbc_payment_methods_types', 'many', 'one'],
  ['tb_payments', 'tb_buyer_orders', 'many', 'one'],
  ['tb_payment_transactions', 'tb_payments', 'many', 'one'],
  ['tb_refunds', 'tb_payments', 'many', 'one'],
  ['tb_refunds', 'tb_cancellations', 'many', 'one', true],
  ['tb_refunds', 'tb_returns', 'many', 'one', true],
  ['tbd_user_payment_methods', 'db_users', 'many', 'one'],
  ['tbd_user_payment_methods', 'tbc_payment_methods_types', 'many', 'one'],
  ['tb_shipments', 'tb_buyer_orders', 'many', 'one'],
  ['tb_shipments', 'tb_user_addresses', 'many', 'one'],
  ['tb_returns', 'tb_buyer_orders', 'many', 'one'],
  ['tb_returns', 'tbd_order_items', 'many', 'one'],
  ['tb_returns', 'db_users', 'many', 'one'],
  ['tbd_return_items', 'tb_returns', 'many', 'one'],
  ['tbd_return_items', 'tbd_order_items', 'many', 'one'],
  ['tb_cancellations', 'tb_buyer_orders', 'many', 'one'],
  ['tb_cancellations', 'db_users', 'many', 'one'],
  ['tbd_cancellation_items', 'tb_cancellations', 'many', 'one'],
  ['tbd_cancellation_items', 'tbd_order_items', 'many', 'one'],
  ['tb_user_addresses', 'db_users', 'many', 'one'],
  ['tbd_address_components', 'tb_user_addresses', 'many', 'one'],
  ['tbd_users_wishlist_products', 'db_users', 'many', 'one'],
  ['tbd_users_wishlist_products', 'tb_products', 'many', 'one']
];

const relationships = R.map(([from, to, fromCardinality, toCardinality, optional], i) => {
  const rel = { id: `rel_${i + 1}`, from, to, fromCardinality, toCardinality };
  if (optional) rel.fromOptional = true;
  return rel;
});

// Rutas explícitas para las referencias que saltan de dominio: salen por el
// pasillo entre columnas y suben por el margen superior, en vez de cruzar las
// tablas intermedias. Las coordenadas siguen la cuadrícula de grid.mjs.
const routeOverrides = {
  // Pagos (col 3, fila 4) -> Cuentas (col 0): pasillo entre Pedidos y Pagos.
  rel_17: { fromSide: 'left', toSide: 'top', via: [[992, 1832], [992, 22], [172, 22]] },
  // Posventa (col 4, fila 2) -> Cuentas (col 0): pasillo entre Pagos y Posventa.
  rel_21: { fromSide: 'right', toSide: 'top', via: [[1320, 2242], [1320, 22], [1156, 22]] },
  // Pagos (col 3, fila 3) -> Cuentas (col 0): mismo pasillo, carril separado.
  rel_24: { fromSide: 'left', toSide: 'top', via: [[1000, 1470], [1000, 8], [172, 8]] }
};
for (const rel of relationships) {
  if (routeOverrides[rel.id]) Object.assign(rel, routeOverrides[rel.id]);
}

const candidate = {
  schema_version: 1,
  diagram_type: 'erd',
  meta: {
    title: 'Modelo relacional E-Commerce · 26 tablas',
    subtitle: 'Esquema ecommerce en PostgreSQL · Unidad 3',
    locale: 'es',
    output: 'docs/archify/mr-ecommerce.html',
    quality_profile: 'standard'
  },
  layout: { mode: 'grid', entityW: 280, gapX: 48, gapY: 34, rowH: 24, headerH: 34 },
  entities,
  relationships,
  cards: [
    {
      dot: 'cyan',
      title: 'Lectura por dominio',
      items: [
        'Cada columna es un dominio funcional y se lee de arriba hacia abajo.',
        'Cuentas, Catálogo, Pedidos y envíos, Pagos, Posventa y Auditoría.',
        'Las llaves PK, FK y UK se marcan en cada columna.'
      ]
    },
    {
      dot: 'emerald',
      title: 'Relaciones',
      items: [
        'Las líneas siguen las llaves foráneas del esquema desplegado.',
        'Las tablas puente usan llave primaria compuesta (pk + fk).',
        'tb_buyer_orders incluye buyer_ID e idempotency_key de la migración.'
      ]
    },
    {
      dot: 'amber',
      title: 'Trazabilidad',
      items: [
        'tb_logs concentra la auditoría SQL con request_id y actor.',
        'Los diccionarios completos están en docs/diccionario-sql.md.',
        'El esquema se crea con sql/00_schema_postgresql.sql y 01_api_migration.sql.'
      ]
    }
  ]
};

writeFileSync(new URL('./candidate.json', import.meta.url), JSON.stringify(candidate, null, 2));
console.log('candidate.json generado:', entities.length, 'tablas,', relationships.length, 'relaciones');
