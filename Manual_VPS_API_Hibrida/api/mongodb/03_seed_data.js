// ============================================================================
// 03_seed_data.js · Datos de demostracion opcionales
//
// Inserta documentos solo si recibe identificadores REALES de PostgreSQL.
// Evita crear referencias huerfanas:
//
//   SEED_USER_ID=12 SEED_PRODUCT_ID=5 SEED_ORDER_ID=30 \
//     mongosh ... < mongodb/03_seed_data.js
//
// Sin variables no inserta nada; solo muestra instrucciones.
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);

const userId = Number(process.env.SEED_USER_ID || 0);
const productId = Number(process.env.SEED_PRODUCT_ID || 0);
const orderId = Number(process.env.SEED_ORDER_ID || 0);
const runTag = process.env.SEED_TAG || `seed-${Date.now()}`;

if (!userId || !productId || !orderId) {
  print('Seed omitido: define SEED_USER_ID, SEED_PRODUCT_ID y SEED_ORDER_ID con IDs existentes en PostgreSQL.');
  quit(0);
}

const now = new Date();

const address = {
  user_id: userId,
  address_label: 'Casa',
  recipient_name: 'Usuario de prueba',
  recipient_phone: '+527771234567',
  street: 'Av. Juarez',
  exterior_number: '100',
  interior_number: null,
  neighborhood: 'Centro',
  city: 'Xicotepec de Juarez',
  state: 'Puebla',
  country: 'MX',
  postal_code: '73000',
  references: `Seed ${runTag}`,
  delivery_instructions: 'Entregar por la tarde',
  latitude: 20.278,
  longitude: -97.961,
  is_default: true,
  status: 'active',
  created_at: now,
  updated_at: now,
  created_by: null
};

const review = {
  product_id: productId,
  user_id: userId,
  rating: 5,
  title: 'Producto de prueba',
  comment: `Documento semilla ${runTag}`,
  verified_purchase: false,
  status: 'active',
  created_at: now,
  updated_at: now
};

const tracking = {
  order_id: orderId,
  shipment_id: null,
  carrier: 'PaqueteExpress',
  tracking_number: `TRK-${runTag}`.toUpperCase(),
  current_status: 'PREPARANDO',
  events: [
    {
      status: 'PENDIENTE',
      description: 'Pedido recibido',
      location: 'Xicotepec de Juarez, Puebla',
      occurred_at: now,
      actor_id: null,
      actor_role: 'seed',
      created_at: now
    },
    {
      status: 'PREPARANDO',
      description: 'Pedido en preparacion',
      location: 'Xicotepec de Juarez, Puebla',
      occurred_at: now,
      actor_id: null,
      actor_role: 'seed',
      created_at: now
    }
  ],
  status: 'active',
  created_at: now,
  updated_at: now,
  created_by: null
};

const addressResult = target.collection('col_users_adress').insertOne(address);
const reviewResult = target.collection('col_products_reviews').insertOne(review);
const trackingResult = target.collection('col_shipment_tracking').insertOne(tracking);

target.collection('col_logs').insertOne({
  event_id: `seed-${Date.now()}`,
  request_id: `seed-${runTag}`,
  actor_id: null,
  actor_role: 'seed',
  ip: '127.0.0.1',
  engine: 'mongodb',
  collection: 'col_users_adress',
  operation: 'Create',
  outcome: 'SUCCESS',
  description: 'Carga de documentos semilla',
  occurred_at: now,
  source: 'mongodb/03_seed_data.js',
  after: {
    address_id: String(addressResult.insertedId),
    review_id: String(reviewResult.insertedId),
    tracking_id: String(trackingResult.insertedId)
  }
});

printjson({
  address: String(addressResult.insertedId),
  review: String(reviewResult.insertedId),
  tracking: String(trackingResult.insertedId)
});
