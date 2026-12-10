// ============================================================================
// 07_verify.js · Verificacion de colecciones, vistas, indices y referencias
//
// Se ejecuta despues de la API o de la simulacion para revisar el estado.
// Las referencias a PostgreSQL se validan desde scripts/check-connections.js
// y desde GET /api/v1/simulation/statistics (invalid_references).
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);

const collections = ['col_users_adress', 'col_products_reviews', 'col_shipment_tracking', 'col_logs'];
const views = ['vw_domicilios_por_usuario', 'vw_resenas_por_producto', 'vw_seguimiento_actual', 'vw_bitacora_por_rol', 'vw_actividad_diaria'];

print('-- Colecciones --');
collections.forEach((name) => {
  const info = target.getCollectionInfos({ name });
  if (!info.length) {
    print(`FALTA ${name}`);
    return;
  }
  const total = target.collection(name).estimatedDocumentCount();
  print(`${name}: ${total} documentos`);
});

print('-- Vistas --');
views.forEach((name) => {
  const info = target.getCollectionInfos({ name, type: 'view' });
  if (!info.length) print(`FALTA ${name}`);
  else print(`${name}: ${target.collection(name).find({}).limit(1).toArray().length ? 'con datos' : 'sin datos'}`);
});

print('-- Indices --');
collections.forEach((name) => {
  print(`\n${name}`);
  target.collection(name).getIndexes().forEach((index) => {
    print(`  ${index.name}: ${JSON.stringify(index.key)}${index.unique ? ' (unique)' : ''}`);
  });
});

print('-- Integridad basica --');
const inactiveWithDefault = target.collection('col_users_adress').countDocuments({
  status: 'active',
  is_default: true,
  user_id: { $exists: false }
});
print(`Domicilios predeterminados sin user_id: ${inactiveWithDefault}`);

const multipleActiveTracking = target
  .collection('col_shipment_tracking')
  .aggregate([
    { $match: { status: 'active' } },
    { $group: { _id: '$order_id', total: { $sum: 1 } } },
    { $match: { total: { $gt: 1 } } },
    { $count: 'orders' }
  ])
  .toArray();
print(`Pedidos con mas de un seguimiento activo: ${multipleActiveTracking.length ? multipleActiveTracking[0].orders : 0}`);

const reviewsOutOfRange = target.collection('col_products_reviews').countDocuments({
  $or: [{ rating: { $lt: 1 } }, { rating: { $gt: 5 } }]
});
print(`Resenas con calificacion fuera de 1..5: ${reviewsOutOfRange}`);

print('\n-- Ultimos eventos de col_logs --');
target
  .collection('col_logs')
  .find({}, { projection: { request_id: 1, actor_role: 1, operation: 1, outcome: 1, occurred_at: 1 } })
  .sort({ occurred_at: -1 })
  .limit(5)
  .forEach((doc) => printjson(doc));
