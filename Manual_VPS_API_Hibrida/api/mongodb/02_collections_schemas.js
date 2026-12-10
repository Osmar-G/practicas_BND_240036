// ============================================================================
// 02_collections_schemas.js · Colecciones y validadores JSON Schema
//
// Conserva los cuatro nombres de la Unidad 2. Las tres colecciones de negocio
// llevan validador; col_logs se deja flexible porque registra eventos de
// distinto origen (API, GraphQL, simulacion, scripts).
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);

function ensureCollection(name, validator) {
  const exists = target.getCollectionInfos({ name }).length > 0;
  if (!exists) {
    if (validator) {
      target.createCollection(name, {
        validator,
        validationLevel: 'moderate',
        validationAction: 'error'
      });
    } else {
      target.createCollection(name);
    }
    print(`Coleccion ${name} creada`);
    return;
  }
  if (validator) {
    target.runCommand({
      collMod: name,
      validator,
      validationLevel: 'moderate',
      validationAction: 'error'
    });
    print(`Validador de ${name} actualizado`);
  } else {
    print(`Coleccion ${name} ya existe (sin validador)`);
  }
}

const numberType = ['int', 'long', 'double'];
const nullableString = ['string', 'null'];

ensureCollection('col_users_adress', {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      'user_id',
      'address_label',
      'recipient_name',
      'street',
      'city',
      'state',
      'country',
      'postal_code',
      'status'
    ],
    properties: {
      user_id: { bsonType: numberType, description: 'ID de db_users.ID' },
      sql_address_id: { bsonType: [...numberType, 'null'], description: 'Espejo en tb_user_addresses.ID' },
      address_label: { bsonType: 'string', maxLength: 80 },
      recipient_name: { bsonType: 'string', maxLength: 200 },
      recipient_phone: { bsonType: nullableString, maxLength: 30 },
      street: { bsonType: 'string', maxLength: 200 },
      exterior_number: { bsonType: nullableString, maxLength: 20 },
      interior_number: { bsonType: nullableString, maxLength: 20 },
      neighborhood: { bsonType: nullableString, maxLength: 120 },
      city: { bsonType: 'string', maxLength: 120 },
      state: { bsonType: 'string', maxLength: 120 },
      country: { bsonType: 'string', maxLength: 3 },
      postal_code: { bsonType: 'string', maxLength: 12 },
      references: { bsonType: nullableString, maxLength: 500 },
      delivery_instructions: { bsonType: nullableString, maxLength: 500 },
      latitude: { bsonType: ['double', 'int', 'long', 'null'] },
      longitude: { bsonType: ['double', 'int', 'long', 'null'] },
      is_default: { bsonType: 'bool' },
      status: { enum: ['active', 'inactive'] },
      created_at: { bsonType: 'date' },
      updated_at: { bsonType: 'date' },
      created_by: { bsonType: [...numberType, 'null'] }
    }
  }
});

ensureCollection('col_products_reviews', {
  $jsonSchema: {
    bsonType: 'object',
    required: ['product_id', 'user_id', 'rating', 'status', 'created_at'],
    properties: {
      product_id: { bsonType: numberType, description: 'ID de tb_products.ID' },
      user_id: { bsonType: numberType, description: 'ID de db_users.ID (autor)' },
      rating: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 5 },
      title: { bsonType: nullableString, maxLength: 120 },
      comment: { bsonType: nullableString, maxLength: 1000 },
      verified_purchase: { bsonType: 'bool' },
      status: { enum: ['active', 'hidden', 'removed'] },
      created_at: { bsonType: 'date' },
      updated_at: { bsonType: 'date' },
      updated_by: { bsonType: [...numberType, 'null'] }
    }
  }
});

ensureCollection('col_shipment_tracking', {
  $jsonSchema: {
    bsonType: 'object',
    required: ['order_id', 'current_status', 'events', 'status', 'created_at'],
    properties: {
      order_id: { bsonType: numberType, description: 'ID de tb_buyer_orders.ID' },
      shipment_id: { bsonType: [...numberType, 'null'], description: 'ID opcional de tb_shipments.ID' },
      carrier: { bsonType: nullableString, maxLength: 120 },
      tracking_number: { bsonType: nullableString, maxLength: 120 },
      current_status: {
        enum: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO', 'FALLIDO', 'DEVUELTO']
      },
      events: {
        bsonType: 'array',
        minItems: 1,
        items: {
          bsonType: 'object',
          required: ['status', 'occurred_at'],
          properties: {
            status: {
              enum: ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO', 'FALLIDO', 'DEVUELTO']
            },
            description: { bsonType: nullableString, maxLength: 500 },
            location: { bsonType: nullableString, maxLength: 200 },
            occurred_at: { bsonType: 'date' },
            actor_id: { bsonType: [...numberType, 'null'] },
            actor_role: { bsonType: nullableString },
            created_at: { bsonType: 'date' }
          }
        }
      },
      status: { enum: ['active', 'inactive'] },
      created_at: { bsonType: 'date' },
      updated_at: { bsonType: 'date' },
      created_by: { bsonType: [...numberType, 'null'] }
    }
  }
});

ensureCollection('col_logs', null);

print('Esquemas NoSQL aplicados.');
