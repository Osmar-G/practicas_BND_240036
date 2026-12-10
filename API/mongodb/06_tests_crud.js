// ============================================================================
// 06_tests_crud.js · Pruebas CRUD y trazabilidad en MongoDB
//
// Usa un identificador de usuario REAL de PostgreSQL para no dejar huerfanos:
//   SEED_USER_ID=12 mongosh ... < mongodb/06_tests_crud.js
//
// Crea, lee, actualiza, registra en col_logs y elimina un domicilio de prueba.
// Tambien valida las cinco vistas.
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);
const userId = Number(process.env.SEED_USER_ID || 0);
const requestId = `test-mongo-${Date.now()}`;

if (!userId) {
  print('Prueba omitida: define SEED_USER_ID con un ID existente en db_users.');
  quit(0);
}

function log(operation, outcome, description, after) {
  target.collection('col_logs').insertOne({
    event_id: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    request_id: requestId,
    actor_id: userId,
    actor_role: 'buyer',
    ip: '127.0.0.1',
    engine: 'mongodb',
    collection: 'col_users_adress',
    operation,
    outcome,
    description,
    occurred_at: new Date(),
    source: 'mongodb/06_tests_crud.js',
    after: after || null
  });
}

const addresses = target.collection('col_users_adress');

// CREATE
const now = new Date();
const doc = {
  user_id: userId,
  address_label: 'Prueba CRUD',
  recipient_name: 'Usuario de prueba',
  recipient_phone: '+527771112233',
  street: 'Calle Prueba',
  exterior_number: '1',
  interior_number: null,
  neighborhood: 'Centro',
  city: 'Xicotepec de Juarez',
  state: 'Puebla',
  country: 'MX',
  postal_code: '73000',
  references: requestId,
  delivery_instructions: null,
  latitude: null,
  longitude: null,
  is_default: false,
  status: 'active',
  created_at: now,
  updated_at: now,
  created_by: userId
};
const inserted = addresses.insertOne(doc);
const _id = inserted.insertedId;
log('Create', 'SUCCESS', 'Alta de domicilio de prueba', { _id: String(_id) });
print(`CREATE ok: ${_id}`);

// READ
const found = addresses.findOne({ _id });
if (!found) throw new Error('READ fallo: no se encontro el documento');
print(`READ ok: ${found.address_label} / ${found.city}`);

// UPDATE (con estado anterior y posterior auditado)
const before = addresses.findOne({ _id });
addresses.updateOne({ _id }, { $set: { address_label: 'Prueba CRUD actualizada', updated_at: new Date() } });
const after = addresses.findOne({ _id });
log('Update', 'SUCCESS', 'Actualizacion de domicilio de prueba', { before, after });
print(`UPDATE ok: ${after.address_label}`);

// Vistas
['vw_domicilios_por_usuario', 'vw_resenas_por_producto', 'vw_seguimiento_actual', 'vw_bitacora_por_rol', 'vw_actividad_diaria']
  .forEach((view) => {
    const sample = target.collection(view).findOne();
    print(`VISTA ${view}: ${sample ? 'con datos' : 'sin datos'}`);
  });

// DELETE (limpieza)
const removed = addresses.deleteOne({ _id });
log('Delete', 'SUCCESS', 'Baja de domicilio de prueba', { _id: String(_id), removed: removed.deletedCount });
print(`DELETE ok: ${removed.deletedCount}`);

const remaining = addresses.countDocuments({ _id });
print(remaining === 0 ? 'Limpieza correcta' : 'ADVERTENCIA: el documento de prueba sigue presente');

// Resumen de la bitacora generada
printjson({
  request_id: requestId,
  eventos: target.collection('col_logs').countDocuments({ request_id: requestId })
});
