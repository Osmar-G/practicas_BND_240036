// ============================================================================
// 04_indexes.js · Indices de las colecciones
//
// Los indices replican los que crea src/db/mongo.js y agregan los necesarios
// para las consultas de bitacora y reportes. createIndex es idempotente.
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);

function ensureIndex(collection, keys, options = {}) {
  const result = target.collection(collection).createIndex(keys, options);
  print(`${collection}: ${JSON.stringify(keys)} -> ${result}`);
}

// col_users_adress
ensureIndex('col_users_adress', { user_id: 1, status: 1 });
ensureIndex('col_users_adress', { user_id: 1, is_default: -1 });
ensureIndex('col_users_adress', { sql_address_id: 1 }, { sparse: true });
ensureIndex('col_users_adress', { 'address_label': 1 });

// col_products_reviews
ensureIndex('col_products_reviews', { product_id: 1, created_at: -1 });
ensureIndex('col_products_reviews', { user_id: 1, created_at: -1 });
ensureIndex('col_products_reviews', { product_id: 1, rating: -1 });
ensureIndex(
  'col_products_reviews',
  { product_id: 1, user_id: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['active', 'hidden'] } },
    name: 'uq_review_active_user_product'
  }
);

// col_shipment_tracking
ensureIndex('col_shipment_tracking', { order_id: 1, created_at: -1 });
ensureIndex('col_shipment_tracking', { order_id: 1, status: 1 });
ensureIndex('col_shipment_tracking', { current_status: 1, updated_at: -1 });
ensureIndex('col_shipment_tracking', { tracking_number: 1 }, { sparse: true });

// col_logs
ensureIndex('col_logs', { request_id: 1, occurred_at: -1 });
ensureIndex('col_logs', { actor_role: 1, operation: 1, occurred_at: -1 });
ensureIndex('col_logs', { collection: 1, operation: 1, occurred_at: -1 });
ensureIndex('col_logs', { outcome: 1, occurred_at: -1 });
ensureIndex('col_logs', { job_id: 1, occurred_at: -1 }, { sparse: true });
ensureIndex('col_logs', { occurred_at: -1 });

print('Indices aplicados. Revisa con db.collection.getIndexes().');
