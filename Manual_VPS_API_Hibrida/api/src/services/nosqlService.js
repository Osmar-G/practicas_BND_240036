'use strict';

const mongo = require('../db/mongo');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { parse } = require('../lib/validate');
const {
  addressSchema,
  reviewCreateSchema,
  reviewUpdateSchema,
  trackingCreateSchema,
  trackingUpdateSchema,
  normalizeTrackingStatus
} = require('../db/schemas');
const {
  assertAuthenticated,
  assertUserAccess,
  assertOrderAccess,
  isStaff,
  loadOrder
} = require('../lib/access');
const { forbidden, notFound, conflict, unprocessable, unavailable, badRequest } = require('../lib/httpError');

const ADDRESS_COLLECTION = mongo.COLLECTIONS.addresses;
const REVIEW_COLLECTION = mongo.COLLECTIONS.reviews;
const TRACKING_COLLECTION = mongo.COLLECTIONS.tracking;

async function collection(name) {
  const db = await mongo.getDb();
  if (!db) throw unavailable('MongoDB no esta disponible');
  return db.collection(name);
}

function pagination(options = {}) {
  const info = repo.pagination(options);
  const sortDirection = String(options.direction || 'DESC').toUpperCase() === 'ASC' ? 1 : -1;
  return { ...info, sort: { created_at: sortDirection, _id: sortDirection } };
}

function paginated(docs, total, info) {
  return {
    data: docs.map(mongo.serialize),
    meta: {
      page: info.page,
      limit: info.limit,
      total,
      pages: Math.ceil(total / info.limit) || 0
    }
  };
}

function assertObjectId(value, label = 'documento') {
  try {
    return mongo.parseObjectId(value);
  } catch (_) {
    throw unprocessable(`El id de ${label} no es un ObjectId valido`);
  }
}

async function userExists(userId) {
  const result = await pg.query('SELECT 1 FROM "db_users" WHERE "ID" = $1 LIMIT 1', [userId]);
  return result.rowCount > 0;
}

async function productExists(productId) {
  const result = await pg.query(
    'SELECT "ID", "name", "status" FROM "tb_products" WHERE "ID" = $1 LIMIT 1',
    [productId]
  );
  return result.rows[0] || null;
}

/* ---------------------------------------------------------------------------
 * col_users_adress
 * ------------------------------------------------------------------------- */

function normalizeAddress(payload) {
  const label = payload.address_label || payload.label || 'Domicilio';
  const phone = payload.recipient_phone || payload.phone || null;
  return {
    address_label: label,
    recipient_name: payload.recipient_name,
    recipient_phone: phone,
    street: payload.street,
    exterior_number: payload.exterior_number || null,
    interior_number: payload.interior_number || null,
    neighborhood: payload.neighborhood || null,
    city: payload.city,
    state: payload.state,
    country: payload.country || 'MX',
    postal_code: payload.postal_code,
    references: payload.references || null,
    delivery_instructions: payload.delivery_instructions || null,
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
    is_default: Boolean(payload.is_default)
  };
}

/**
 * La coleccion `col_users_adress` es la fuente de verdad del domicilio.
 * `tb_user_addresses` se mantiene como espejo SQL porque `tb_shipments`
 * necesita una llave foranea numerica (`address_ID`) y porque los reportes
 * relacionales consultan columnas planas. El campo `sql_address_id` del
 * documento guarda la correspondencia entre ambos motores.
 */
function addressMirrorValues(doc) {
  return [
    doc.address_label || doc.label || 'Domicilio',
    doc.recipient_name || null,
    doc.recipient_phone || doc.phone || null,
    doc.delivery_instructions || null,
    doc.latitude ?? null,
    doc.longitude ?? null,
    Boolean(doc.is_default)
  ];
}

async function saveAddressMirror(userId, sqlAddressId, doc) {
  const values = addressMirrorValues(doc);
  return pg.withTransaction(async (client) => {
    if (values[6]) {
      await client.query(
        `UPDATE "tb_user_addresses"
            SET "is_default" = false, "last_update" = CURRENT_TIMESTAMP
          WHERE "user_ID" = $1
            AND "is_default" = true
            AND "status" = true
            AND ($2::bigint IS NULL OR "ID" <> $2::bigint)`,
        [userId, sqlAddressId]
      );
    }

    if (sqlAddressId) {
      const updated = await client.query(
        `UPDATE "tb_user_addresses"
            SET "address_label" = $2, "recipient_name" = $3, "recipient_phone" = $4,
                "delivery_instructions" = $5, "latitude" = $6, "longitude" = $7,
                "is_default" = $8, "status" = true, "last_update" = CURRENT_TIMESTAMP
          WHERE "ID" = $1 AND "user_ID" = $9
          RETURNING "ID"`,
        [sqlAddressId, ...values, userId]
      );
      if (updated.rowCount) return updated.rows[0].ID;
    }

    const inserted = await client.query(
      `INSERT INTO "tb_user_addresses"
         ("user_ID", "address_label", "recipient_name", "recipient_phone",
          "delivery_instructions", "latitude", "longitude", "is_default",
          "status", "creation_date", "last_update")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING "ID"`,
      [userId, ...values]
    );
    return inserted.rows[0].ID;
  });
}

function serializeAddress(doc) {
  const value = mongo.serialize(doc);
  if (value) value.address_id = value.sql_address_id ?? null;
  return value;
}

async function listAddresses(userId, options = {}) {
  const col = await collection(ADDRESS_COLLECTION);
  const info = pagination(options);
  const filter = { user_id: Number(userId) };
  filter.status = options.includeInactive ? { $in: ['active', 'inactive'] } : 'active';
  if (options.is_default !== undefined) filter.is_default = options.is_default;

  const [docs, total] = await Promise.all([
    col.find(filter).sort({ is_default: -1, created_at: -1 }).skip(info.offset).limit(info.limit).toArray(),
    col.countDocuments(filter)
  ]);
  const result = paginated(docs, total, info);
  result.data = result.data.map((doc) => ({ ...doc, address_id: doc.sql_address_id ?? null }));
  return result;
}

async function getAddress(userId, id) {
  const col = await collection(ADDRESS_COLLECTION);
  const doc = await col.findOne({ _id: assertObjectId(id, 'domicilio'), user_id: Number(userId) });
  if (!doc) throw notFound('Domicilio no encontrado');
  return serializeAddress(doc);
}

async function assertAddressAccess(actor, userId) {
  assertUserAccess(actor, userId);
}

async function createAddress(actor, userId, payload) {
  assertAddressAccess(actor, userId);
  const data = normalizeAddress(parse(addressSchema, payload, 'Domicilio invalido'));
  if (!(await userExists(userId))) throw notFound('El usuario indicado no existe');

  const col = await collection(ADDRESS_COLLECTION);
  if (data.is_default) {
    await col.updateMany({ user_id: Number(userId), status: 'active', is_default: true }, { $set: { is_default: false, updated_at: new Date() } });
  }
  const now = new Date();
  const doc = {
    ...data,
    user_id: Number(userId),
    status: 'active',
    created_at: now,
    updated_at: now,
    created_by: actor ? actor.id : null
  };
  const result = await col.insertOne(doc);
  doc._id = result.insertedId;

  try {
    const sqlAddressId = await saveAddressMirror(userId, null, data);
    doc.sql_address_id = sqlAddressId;
    await col.updateOne({ _id: doc._id }, { $set: { sql_address_id: sqlAddressId } });
  } catch (error) {
    // Compensacion: si el espejo SQL falla, no debe quedar un domicilio
    // huerfano en Mongo que luego no pueda usarse para un envio.
    await col.deleteOne({ _id: doc._id }).catch(() => {});
    throw error;
  }

  await audit.nosqlEvent({
    collection: ADDRESS_COLLECTION,
    operation: 'Create',
    recordId: result.insertedId,
    description: `Alta de domicilio para el usuario ${userId}`,
    after: doc
  });
  return serializeAddress(doc);
}

async function updateAddress(actor, userId, id, payload) {
  assertAddressAccess(actor, userId);
  const objectId = assertObjectId(id, 'domicilio');
  const parsed = parse(addressSchema.partial(), payload, 'Domicilio invalido');

  const col = await collection(ADDRESS_COLLECTION);
  const before = await col.findOne({ _id: objectId, user_id: Number(userId) });
  if (!before) throw notFound('Domicilio no encontrado');

  const after = { updated_at: new Date() };
  const assign = (key, value) => {
    if (value !== undefined) after[key] = value;
  };
  assign('address_label', parsed.address_label !== undefined ? parsed.address_label : parsed.label);
  assign('recipient_name', parsed.recipient_name);
  assign('recipient_phone', parsed.recipient_phone !== undefined ? parsed.recipient_phone : parsed.phone);
  assign('street', parsed.street);
  assign('exterior_number', parsed.exterior_number);
  assign('interior_number', parsed.interior_number);
  assign('neighborhood', parsed.neighborhood);
  assign('city', parsed.city);
  assign('state', parsed.state);
  assign('country', parsed.country);
  assign('postal_code', parsed.postal_code);
  assign('references', parsed.references);
  assign('delivery_instructions', parsed.delivery_instructions);
  assign('latitude', parsed.latitude);
  assign('longitude', parsed.longitude);
  assign('is_default', parsed.is_default);

  if (after.is_default) {
    await col.updateMany(
      { user_id: Number(userId), status: 'active', is_default: true, _id: { $ne: objectId } },
      { $set: { is_default: false, updated_at: new Date() } }
    );
  }
  if (Object.keys(after).length === 1) throw badRequest('No se enviaron campos permitidos para actualizar');
  await col.updateOne({ _id: objectId, user_id: Number(userId) }, { $set: after });
  const updated = { ...before, ...after };

  try {
    const sqlAddressId = await saveAddressMirror(userId, before.sql_address_id ?? null, updated);
    if (Number(sqlAddressId) !== Number(before.sql_address_id)) {
      await col.updateOne({ _id: objectId, user_id: Number(userId) }, { $set: { sql_address_id: sqlAddressId } });
      updated.sql_address_id = sqlAddressId;
    }
  } catch (error) {
    // Si el espejo SQL no se pudo actualizar, se restaura el documento Mongo
    // para no dejar ambos motores con estados diferentes.
    await col.replaceOne({ _id: objectId, user_id: Number(userId) }, before).catch(() => {});
    throw error;
  }

  await audit.nosqlEvent({
    collection: ADDRESS_COLLECTION,
    operation: 'Update',
    recordId: objectId,
    description: `Actualizacion de domicilio del usuario ${userId}`,
    before,
    after: updated
  });
  return serializeAddress(updated);
}

async function deleteAddress(actor, userId, id) {
  assertAddressAccess(actor, userId);
  const objectId = assertObjectId(id, 'domicilio');
  const col = await collection(ADDRESS_COLLECTION);
  const before = await col.findOne({ _id: objectId, user_id: Number(userId) });
  if (!before) throw notFound('Domicilio no encontrado');
  const now = new Date();
  await col.updateOne(
    { _id: objectId, user_id: Number(userId) },
    { $set: { status: 'inactive', is_default: false, updated_at: now, deleted_at: now } }
  );

  try {
    if (before.sql_address_id) {
      await pg.query(
        `UPDATE "tb_user_addresses"
            SET "status" = false, "is_default" = false, "last_update" = CURRENT_TIMESTAMP
          WHERE "ID" = $1 AND "user_ID" = $2`,
        [before.sql_address_id, userId]
      );
    }
  } catch (error) {
    await col.replaceOne({ _id: objectId, user_id: Number(userId) }, before).catch(() => {});
    throw error;
  }

  await audit.nosqlEvent({
    collection: ADDRESS_COLLECTION,
    operation: 'Delete',
    recordId: objectId,
    description: `Baja logica de domicilio del usuario ${userId}`,
    before,
    after: { ...before, status: 'inactive', is_default: false, updated_at: now }
  });
  return { id: String(objectId), address_id: before.sql_address_id ?? null, status: 'inactive' };
}

/* ---------------------------------------------------------------------------
 * col_products_reviews
 * ------------------------------------------------------------------------- */

async function verifiedPurchase(userId, productId) {
  try {
    const result = await pg.query(
      `SELECT 1
         FROM "tbd_order_items" oi
         JOIN "tb_buyer_orders" o ON o."ID" = oi."seller_order_ID"
        WHERE o."buyer_ID" = $1
          AND oi."product_ID" = $2
          AND o."fulfillment_status" = 'Delivered'
        LIMIT 1`,
      [userId, productId]
    );
    return result.rowCount > 0;
  } catch (_) {
    // Si la migracion que agrega buyer_ID aun no se aplico, no se bloquea la resena.
    return false;
  }
}

async function listReviews(productId, options = {}) {
  const product = await productExists(productId);
  if (!product) throw notFound('Producto no encontrado');

  const col = await collection(REVIEW_COLLECTION);
  const info = pagination(options);
  const filter = { product_id: Number(productId) };
  if (options.includeHidden) {
    filter.status = options.status ? options.status : { $in: ['active', 'hidden', 'removed'] };
  } else {
    filter.status = 'active';
  }
  if (options.rating) filter.rating = Number(options.rating);
  if (options.user_id) filter.user_id = Number(options.user_id);

  const [docs, total] = await Promise.all([
    col.find(filter).sort(info.sort).skip(info.offset).limit(info.limit).toArray(),
    col.countDocuments(filter)
  ]);
  return paginated(docs, total, info);
}

async function getReview(productId, id) {
  const col = await collection(REVIEW_COLLECTION);
  const doc = await col.findOne({ _id: assertObjectId(id, 'resena'), product_id: Number(productId) });
  if (!doc) throw notFound('Resena no encontrada');
  return mongo.serialize(doc);
}

async function createReview(actor, productId, payload) {
  assertAuthenticated(actor);
  const product = await productExists(productId);
  if (!product) throw notFound('Producto no encontrado');
  if (product.status === false) throw conflict('El producto esta inactivo y no admite resenas');

  const data = parse(reviewCreateSchema, payload, 'Resena invalida');
  const col = await collection(REVIEW_COLLECTION);
  const existing = await col.findOne({
    product_id: Number(productId),
    user_id: Number(actor.id),
    status: { $in: ['active', 'hidden'] }
  });
  if (existing) throw conflict('Ya existe una resena de este usuario para el producto', { review_id: String(existing._id) });

  const now = new Date();
  const doc = {
    product_id: Number(productId),
    user_id: Number(actor.id),
    rating: data.rating,
    title: data.title || null,
    comment: data.comment || null,
    verified_purchase: await verifiedPurchase(actor.id, productId),
    status: 'active',
    created_at: now,
    updated_at: now
  };
  const result = await col.insertOne(doc);
  doc._id = result.insertedId;

  await audit.nosqlEvent({
    collection: REVIEW_COLLECTION,
    operation: 'Create',
    recordId: result.insertedId,
    description: `Alta de resena del producto ${productId} por el usuario ${actor.id}`,
    after: doc
  });
  return mongo.serialize(doc);
}

async function updateReview(actor, productId, id, payload, { canModerate = false } = {}) {
  assertAuthenticated(actor);
  const data = parse(reviewUpdateSchema, payload, 'Resena invalida');
  const objectId = assertObjectId(id, 'resena');
  const col = await collection(REVIEW_COLLECTION);
  const before = await col.findOne({ _id: objectId, product_id: Number(productId) });
  if (!before) throw notFound('Resena no encontrada');

  const owner = Number(before.user_id) === Number(actor.id);
  if (!owner && !canModerate && !isStaff(actor)) {
    throw forbidden('Solo el autor o un moderador puede editar la resena');
  }

  const update = { updated_at: new Date(), updated_by: actor.id };
  if (data.rating !== undefined) {
    if (!owner && !canModerate) throw forbidden('Solo el autor puede cambiar la calificacion');
    update.rating = data.rating;
  }
  if (data.title !== undefined) update.title = data.title;
  if (data.comment !== undefined) update.comment = data.comment;
  if (data.status !== undefined) {
    if (!canModerate && !isStaff(actor)) throw forbidden('Solo un moderador puede cambiar el estado de la resena');
    update.status = data.status;
  }

  await col.updateOne({ _id: objectId, product_id: Number(productId) }, { $set: update });
  const updated = { ...before, ...update };

  await audit.nosqlEvent({
    collection: REVIEW_COLLECTION,
    operation: 'Update',
    recordId: objectId,
    description: `Actualizacion de resena ${objectId} del producto ${productId}`,
    before,
    after: updated
  });
  return mongo.serialize(updated);
}

async function deleteReview(actor, productId, id, { canModerate = false } = {}) {
  assertAuthenticated(actor);
  const objectId = assertObjectId(id, 'resena');
  const col = await collection(REVIEW_COLLECTION);
  const before = await col.findOne({ _id: objectId, product_id: Number(productId) });
  if (!before) throw notFound('Resena no encontrada');
  const owner = Number(before.user_id) === Number(actor.id);
  if (!owner && !canModerate && !isStaff(actor)) {
    throw forbidden('Solo el autor o un moderador puede eliminar la resena');
  }
  const now = new Date();
  const update = { status: 'removed', updated_at: now, removed_at: now, removed_by: actor.id };
  await col.updateOne({ _id: objectId, product_id: Number(productId) }, { $set: update });

  await audit.nosqlEvent({
    collection: REVIEW_COLLECTION,
    operation: 'Delete',
    recordId: objectId,
    description: `Baja logica de resena ${objectId} del producto ${productId}`,
    before,
    after: { ...before, ...update }
  });
  return { id: String(objectId), status: 'removed' };
}

async function reviewSummary(productId) {
  const col = await collection(REVIEW_COLLECTION);
  const rows = await col
    .aggregate([
      { $match: { product_id: Number(productId), status: 'active' } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          average: { $avg: '$rating' },
          distribution: { $push: '$rating' }
        }
      }
    ])
    .toArray();
  const row = rows[0] || { total: 0, average: null, distribution: [] };
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const rating of row.distribution || []) distribution[rating] = (distribution[rating] || 0) + 1;
  return {
    total_reviews: row.total || 0,
    average_rating: row.average === null || row.average === undefined ? null : Number(row.average.toFixed(2)),
    rating_distribution: distribution
  };
}

/* ---------------------------------------------------------------------------
 * col_shipment_tracking
 * ------------------------------------------------------------------------- */

function normalizeEventStatus(status) {
  return normalizeTrackingStatus(status);
}

async function listTracking(orderId, options = {}) {
  const col = await collection(TRACKING_COLLECTION);
  const info = pagination(options);
  const filter = { order_id: Number(orderId) };
  filter.status = options.includeInactive ? { $in: ['active', 'inactive'] } : 'active';

  const [docs, total] = await Promise.all([
    col.find(filter).sort({ created_at: -1 }).skip(info.offset).limit(info.limit).toArray(),
    col.countDocuments(filter)
  ]);
  return paginated(docs, total, info);
}

async function getTracking(orderId, id) {
  const col = await collection(TRACKING_COLLECTION);
  const doc = await col.findOne({ _id: assertObjectId(id, 'seguimiento'), order_id: Number(orderId) });
  if (!doc) throw notFound('Seguimiento no encontrado');
  return mongo.serialize(doc);
}

function buildEvent(payload, actor) {
  const occurred = payload.occurred_at ? new Date(payload.occurred_at) : new Date();
  if (Number.isNaN(occurred.getTime())) throw unprocessable('La fecha del evento no es valida');
  return {
    status: normalizeEventStatus(payload.status),
    description: payload.description || null,
    location: payload.location || null,
    occurred_at: occurred,
    actor_id: actor ? Number(actor.id) : null,
    actor_role: actor ? actor.role : null,
    created_at: new Date()
  };
}

async function createTracking(actor, orderId, payload, { internal = false } = {}) {
  assertAuthenticated(actor);
  const order = await loadOrder(orderId);
  assertOrderAccess(actor, order);
  if (!internal && Number(order.buyer_ID) === Number(actor.id) && !isStaff(actor)) {
    throw forbidden('El comprador no puede crear el seguimiento; solo consultarlo');
  }

  const data = parse(trackingCreateSchema, payload, 'Seguimiento invalido');
  const col = await collection(TRACKING_COLLECTION);
  const existing = await col.findOne({ order_id: Number(orderId), status: 'active' });
  if (existing) throw conflict('El pedido ya tiene un seguimiento activo', { tracking_id: String(existing._id) });

  const event = buildEvent({ ...data, status: data.status || 'PENDIENTE' }, actor);
  const now = new Date();
  const doc = {
    order_id: Number(orderId),
    shipment_id: data.shipment_id || null,
    carrier: data.carrier || null,
    tracking_number: data.tracking_number || null,
    current_status: event.status,
    events: [event],
    status: 'active',
    created_at: now,
    updated_at: now,
    created_by: actor.id
  };
  const result = await col.insertOne(doc);
  doc._id = result.insertedId;

  await audit.nosqlEvent({
    collection: TRACKING_COLLECTION,
    operation: 'Create',
    recordId: result.insertedId,
    description: `Alta de seguimiento para el pedido ${orderId}`,
    after: doc
  });
  return mongo.serialize(doc);
}

async function updateTracking(actor, orderId, id, payload, { internal = false } = {}) {
  assertAuthenticated(actor);
  const order = await loadOrder(orderId);
  assertOrderAccess(actor, order);
  if (!internal && Number(order.buyer_ID) === Number(actor.id) && !isStaff(actor)) {
    throw forbidden('El comprador no puede modificar el seguimiento; solo consultarlo');
  }

  const data = parse(trackingUpdateSchema, payload, 'Seguimiento invalido');
  const objectId = assertObjectId(id, 'seguimiento');
  const col = await collection(TRACKING_COLLECTION);
  const before = await col.findOne({ _id: objectId, order_id: Number(orderId) });
  if (!before) throw notFound('Seguimiento no encontrado');

  const events = Array.isArray(before.events) ? before.events.slice() : [];
  const last = events.length ? events[events.length - 1] : null;
  const eventStatus = data.status || before.current_status || 'PENDIENTE';
  const event = buildEvent({ ...data, status: eventStatus }, actor);

  if (last) {
    const lastDate = new Date(last.occurred_at || last.created_at);
    if (event.occurred_at.getTime() < lastDate.getTime()) {
      throw unprocessable('La cronologia del seguimiento no puede retroceder', {
        last_event_at: lastDate.toISOString(),
        received_at: event.occurred_at.toISOString()
      });
    }
  }
  events.push(event);

  const update = {
    events,
    current_status: event.status,
    updated_at: new Date(),
    updated_by: actor.id
  };
  if (data.carrier !== undefined) update.carrier = data.carrier;
  if (data.tracking_number !== undefined) update.tracking_number = data.tracking_number;

  await col.updateOne({ _id: objectId, order_id: Number(orderId) }, { $set: update });
  const updated = { ...before, ...update };

  await audit.nosqlEvent({
    collection: TRACKING_COLLECTION,
    operation: 'Update',
    recordId: objectId,
    description: `Evento ${event.status} agregado al seguimiento del pedido ${orderId}`,
    before,
    after: updated
  });
  return mongo.serialize(updated);
}

async function deleteTracking(actor, orderId, id) {
  assertAuthenticated(actor);
  if (!isStaff(actor)) throw forbidden('Solo un administrador puede dar de baja un seguimiento');
  const objectId = assertObjectId(id, 'seguimiento');
  const col = await collection(TRACKING_COLLECTION);
  const before = await col.findOne({ _id: objectId, order_id: Number(orderId) });
  if (!before) throw notFound('Seguimiento no encontrado');
  const now = new Date();
  const update = { status: 'inactive', updated_at: now, deleted_at: now, deleted_by: actor.id };
  await col.updateOne({ _id: objectId, order_id: Number(orderId) }, { $set: update });

  await audit.nosqlEvent({
    collection: TRACKING_COLLECTION,
    operation: 'Delete',
    recordId: objectId,
    description: `Baja logica de seguimiento del pedido ${orderId}`,
    before,
    after: { ...before, ...update }
  });
  return { id: String(objectId), status: 'inactive' };
}

async function trackingHistory(orderId) {
  const col = await collection(TRACKING_COLLECTION);
  const docs = await col
    .find({ order_id: Number(orderId), status: 'active' })
    .sort({ created_at: -1 })
    .toArray();
  return docs.map(mongo.serialize);
}

async function latestTracking(orderId) {
  const col = await collection(TRACKING_COLLECTION);
  const doc = await col.findOne({ order_id: Number(orderId), status: 'active' });
  return mongo.serialize(doc || null);
}

module.exports = {
  listAddresses,
  getAddress,
  createAddress,
  updateAddress,
  deleteAddress,
  listReviews,
  getReview,
  createReview,
  updateReview,
  deleteReview,
  reviewSummary,
  listTracking,
  getTracking,
  createTracking,
  updateTracking,
  deleteTracking,
  trackingHistory,
  latestTracking,
  assertObjectId
};
