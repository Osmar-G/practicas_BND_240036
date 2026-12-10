'use strict';

const { MongoClient, ObjectId } = require('mongodb');
const env = require('../config/env');

let client = null;
let db = null;
let connecting = null;
let lastError = null;

const COLLECTIONS = {
  addresses: 'col_users_adress',
  reviews: 'col_products_reviews',
  tracking: 'col_shipment_tracking',
  logs: 'col_logs'
};

async function createIndexes(database) {
  await Promise.all([
    database.collection(COLLECTIONS.addresses).createIndex({ user_id: 1, status: 1 }),
    database.collection(COLLECTIONS.addresses).createIndex({ user_id: 1, is_default: -1 }),
    database.collection(COLLECTIONS.reviews).createIndex({ product_id: 1, created_at: -1 }),
    database.collection(COLLECTIONS.reviews).createIndex({ user_id: 1, created_at: -1 }),
    database
      .collection(COLLECTIONS.reviews)
      .createIndex(
        { product_id: 1, user_id: 1 },
        { unique: true, partialFilterExpression: { status: { $in: ['active', 'hidden'] } } }
      ),
    database.collection(COLLECTIONS.tracking).createIndex({ order_id: 1, created_at: -1 }),
    database
      .collection(COLLECTIONS.tracking)
      .createIndex({ order_id: 1 }, { unique: true, partialFilterExpression: { status: 'active' } }),
    database.collection(COLLECTIONS.tracking).createIndex({ tracking_number: 1 }),
    database.collection(COLLECTIONS.logs).createIndex({ request_id: 1 }),
    database.collection(COLLECTIONS.logs).createIndex({ occurred_at: -1 }),
    database.collection(COLLECTIONS.logs).createIndex({ actor_id: 1, occurred_at: -1 }),
    database.collection(COLLECTIONS.logs).createIndex({ operation: 1, outcome: 1 })
  ]);
}

async function connect() {
  if (db) return db;
  if (connecting) return connecting;
  connecting = (async () => {
    try {
      client = new MongoClient(env.mongo.uri, {
        serverSelectionTimeoutMS: env.mongo.serverSelectionTimeoutMS,
        appName: 'ecommerce-hybrid-api'
      });
      await client.connect();
      db = client.db(env.mongo.database);
      try {
        await createIndexes(db);
      } catch (indexError) {
        console.error('[mongo] advertencia al crear indices:', indexError.message);
      }
      lastError = null;
      console.log(`[mongo] conectado a ${env.mongo.database}`);
      return db;
    } catch (error) {
      lastError = error;
      db = null;
      console.error('[mongo] no se pudo conectar:', error.message);
      return null;
    } finally {
      connecting = null;
    }
  })();
  return connecting;
}

async function getDb() {
  if (db) return db;
  return connect();
}

async function healthCheck() {
  const started = Date.now();
  const database = await getDb();
  if (!database) {
    return { status: 'down', error: lastError ? lastError.message : 'sin conexion', latency_ms: Date.now() - started };
  }
  try {
    await database.command({ ping: 1 });
    return { status: 'up', latency_ms: Date.now() - started };
  } catch (error) {
    return { status: 'down', error: error.message, latency_ms: Date.now() - started };
  }
}

function parseObjectId(value) {
  if (!ObjectId.isValid(value)) {
    const error = new Error('Identificador de documento invalido');
    error.status = 422;
    error.code = 'INVALID_OBJECT_ID';
    throw error;
  }
  return new ObjectId(value);
}

function serialize(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: _id ? String(_id) : undefined, ...rest };
}

async function close() {
  if (client) await client.close();
  client = null;
  db = null;
}

module.exports = { COLLECTIONS, connect, getDb, healthCheck, parseObjectId, serialize, close, ObjectId };
