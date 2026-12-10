import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { MongoClient } from 'mongodb';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';

const PORT = Number(process.env.GRAPHQL_PORT || process.env.PORT || 4000);
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const MONGO_DB_NAME = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const JWT_SECRET = process.env.GRAPHQL_JWT_SECRET || process.env.JWT_SECRET || '';
const JWT_ISSUER = process.env.JWT_ISSUER || 'ecommerce-hybrid-api';
const ALLOWED_WRITE_ROLES = ['superadmin', 'admin', 'seller', 'buyer', 'common'];
const REVIEWS = 'col_products_reviews';
const LOGS = 'col_logs';

/* ------------------------------- MongoDB -------------------------------- */

let mongoClient = null;
let mongoDb = null;
let mongoError = null;

async function getMongo() {
  if (mongoDb) return mongoDb;
  try {
    mongoClient = new MongoClient(MONGO_URI, {
      serverSelectionTimeoutMS: Number(process.env.MONGO_TIMEOUT_MS || 5000)
    });
    await mongoClient.connect();
    mongoDb = mongoClient.db(MONGO_DB_NAME);
    mongoError = null;
    return mongoDb;
  } catch (error) {
    mongoError = error.message;
    if (mongoClient) await mongoClient.close().catch(() => {});
    mongoClient = null;
    throw new Error('MongoDB no disponible');
  }
}

/* ------------------------------- PostgreSQL ------------------------------ */

// TODO(VPS): el esquema real del stack es `ecommerce`. Define POSTGRES_SCHEMA
// en graphql/.env (o en el entorno del contenedor) si el equipo usa otro.
// Si el usuario tecnico no puede ejecutar SET search_path, califica las tablas
// en las consultas o configura `ALTER ROLE <usuario> SET search_path = ecommerce, public`.
const PG_SCHEMA =
  String(process.env.POSTGRES_SCHEMA || 'ecommerce')
    .replace(/[^a-zA-Z0-9_]/g, '') || 'ecommerce';

const pool = new pg.Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: String(process.env.POSTGRES_SSL || 'false') === 'true' ? { rejectUnauthorized: false } : false,
        connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 8000)
      }
    : {
        host: process.env.POSTGRES_HOST || 'localhost',
        port: Number(process.env.POSTGRES_PORT || 5432),
        database: process.env.POSTGRES_DB || 'ecommerce_sql',
        user: process.env.POSTGRES_USER || 'ecommerce_api',
        password: process.env.POSTGRES_PASSWORD || '',
        ssl: String(process.env.POSTGRES_SSL || 'false') === 'true' ? { rejectUnauthorized: false } : false,
        connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 8000)
      }
);
pool.on('error', (error) => console.error('[graphql][postgres]', error.message));

// Las consultas usan nombres sin calificar ("tb_products", "db_users").
// Fijar search_path en cada conexion evita depender del search_path del rol.
pool.on('connect', (client) => {
  client
    .query(`SET search_path TO "${PG_SCHEMA}", public`)
    .catch((error) => console.error('[graphql][postgres] no se pudo fijar search_path:', error.message));
});

/* -------------------------------- Auditoria ------------------------------ */

function requestId(req) {
  return req.header('x-request-id') || `gql-${crypto.randomUUID()}`;
}

function clientIp(req) {
  return (req.header('x-forwarded-for') || req.socket.remoteAddress || '').split(',')[0].trim() || null;
}

async function writeLog({ req, actor, operation, outcome, description, recordId = null, after = null, error = null }) {
  try {
    const db = await getMongo();
    await db.collection(LOGS).insertOne({
      event_id: `evt-${crypto.randomUUID()}`,
      request_id: requestId(req),
      job_id: null,
      actor_id: actor ? actor.id : null,
      actor_role: actor ? actor.role : 'not_registered',
      occurred_at: new Date(),
      ip: clientIp(req),
      engine: 'graphql',
      resource: REVIEWS,
      collection: REVIEWS,
      record_id: recordId ? String(recordId) : null,
      operation,
      method: 'POST',
      endpoint: '/graphql',
      outcome,
      http_status: 200,
      description,
      source: 'graphql',
      duration_ms: null,
      after,
      error
    });
  } catch (_) {
    /* la bitacora no debe tumbar la operacion */
  }
}

/* ------------------------------ Autenticacion ---------------------------- */

function actorFromRequest(req) {
  const header = req.header('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (!/^Bearer$/i.test(scheme || '') || !token) return { actor: null, error: null };
  if (!JWT_SECRET) return { actor: null, error: 'El servicio GraphQL no tiene secreto JWT configurado' };
  try {
    const payload = jwt.verify(token, JWT_SECRET, { issuer: JWT_ISSUER });
    const id = Number(payload.sub ?? payload.id);
    if (!Number.isInteger(id) || id <= 0) return { actor: null, error: 'JWT sin identificador valido' };
    return { actor: { id, role: payload.role || payload.rol || 'common' }, error: null };
  } catch (error) {
    return { actor: null, error: `JWT invalido o expirado: ${error.message}` };
  }
}

/* --------------------------------- Schema -------------------------------- */

const typeDefs = `#graphql
  type Review {
    _id: ID!
    product_id: Int!
    user_id: Int!
    rating: Int!
    title: String
    comment: String
    verified_purchase: Boolean!
    status: String!
    created_at: String
    updated_at: String
  }

  type ReviewResult {
    _id: ID!
    success: Boolean!
    message: String
  }

  type Health {
    status: String!
    mongodb: String!
    postgresql: String!
    timestamp: String!
  }

  type Query {
    getReviewsByProduct(product_id: Int!, limit: Int = 20, offset: Int = 0, min_rating: Int): [Review!]!
    health: Health!
  }

  type Mutation {
    addReview(product_id: Int!, rating: Int!, comment: String, title: String): ReviewResult!
  }
`;

function serializeReview(doc) {
  return {
    _id: String(doc._id),
    product_id: Number(doc.product_id),
    user_id: Number(doc.user_id),
    rating: Number(doc.rating),
    title: doc.title || null,
    comment: doc.comment || null,
    verified_purchase: Boolean(doc.verified_purchase),
    status: doc.status || 'active',
    created_at: doc.created_at ? new Date(doc.created_at).toISOString() : null,
    updated_at: doc.updated_at ? new Date(doc.updated_at).toISOString() : null
  };
}

const resolvers = {
  Query: {
    getReviewsByProduct: async (_parent, { product_id, limit, offset, min_rating }) => {
      const db = await getMongo();
      const filter = { product_id: Number(product_id), status: 'active' };
      if (min_rating) filter.rating = { $gte: Number(min_rating) };
      const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
      const safeOffset = Math.max(Number(offset) || 0, 0);
      const docs = await db
        .collection(REVIEWS)
        .find(filter)
        .sort({ created_at: -1 })
        .skip(safeOffset)
        .limit(safeLimit)
        .toArray();
      return docs.map(serializeReview);
    },
    health: async () => {
      let mongoStatus = 'up';
      let postgresStatus = 'up';
      try {
        const db = await getMongo();
        await db.command({ ping: 1 });
      } catch (_) {
        mongoStatus = mongoError ? `down: ${mongoError}` : 'down';
      }
      try {
        await pool.query('SELECT 1');
      } catch (error) {
        postgresStatus = `down: ${error.message}`;
      }
      return {
        status: mongoStatus === 'up' && postgresStatus === 'up' ? 'ok' : 'degraded',
        mongodb: mongoStatus,
        postgresql: postgresStatus,
        timestamp: new Date().toISOString()
      };
    }
  },
  Mutation: {
    addReview: async (_parent, { product_id, rating, comment, title }, context) => {
      const { actor, error: authError } = context;
      if (!actor) {
        await writeLog({
          req: context.req,
          actor: null,
          operation: 'Create',
          outcome: 'DENIED',
          description: 'Intento de mutacion addReview sin JWT valido',
          error: authError
        });
        throw new Error(authError || 'La mutacion addReview requiere Authorization: Bearer <JWT>');
      }
      if (!ALLOWED_WRITE_ROLES.includes(actor.role)) {
        await writeLog({
          req: context.req,
          actor,
          operation: 'Create',
          outcome: 'DENIED',
          description: `Rol ${actor.role} sin permiso para crear resenas`
        });
        throw new Error(`El rol ${actor.role} no puede crear resenas`);
      }
      const productId = Number(product_id);
      const numericRating = Number(rating);
      if (!Number.isInteger(productId) || productId <= 0) throw new Error('product_id debe ser un entero positivo');
      if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
        throw new Error('rating debe ser un entero entre 1 y 5');
      }
      if (comment && String(comment).length > 1000) throw new Error('comment excede 1000 caracteres');
      if (title && String(title).length > 120) throw new Error('title excede 120 caracteres');

      // Referencias SQL: no crear documentos huerfanos.
      const product = await pool
        .query('SELECT "ID" FROM "tb_products" WHERE "ID" = $1 AND "status" = true LIMIT 1', [productId])
        .catch(() => {
          throw new Error('PostgreSQL no disponible: no se puede validar el producto');
        });
      if (!product.rowCount) throw new Error('El producto no existe o esta inactivo');

      const user = await pool.query('SELECT "ID" FROM "db_users" WHERE "ID" = $1 AND "status" = true LIMIT 1', [
        actor.id
      ]);
      if (!user.rowCount) throw new Error('El usuario del JWT no existe o esta inactivo');

      const db = await getMongo();
      const collection = db.collection(REVIEWS);
      const existing = await collection.findOne({
        product_id: productId,
        user_id: actor.id,
        status: { $in: ['active', 'hidden'] }
      });
      if (existing) throw new Error('Ya existe una resena de este usuario para el producto');

      const now = new Date();
      const doc = {
        product_id: productId,
        user_id: actor.id,
        rating: numericRating,
        title: title || null,
        comment: comment || null,
        verified_purchase: false,
        status: 'active',
        created_at: now,
        updated_at: now
      };
      const result = await collection.insertOne(doc);
      await writeLog({
        req: context.req,
        actor,
        operation: 'Create',
        outcome: 'SUCCESS',
        description: `Resena GraphQL del producto ${productId}`,
        recordId: result.insertedId,
        after: doc
      });
      return { _id: String(result.insertedId), success: true, message: 'Resena creada' };
    }
  }
};

/* --------------------------------- Servidor ------------------------------ */

const app = express();
const origins = (process.env.GRAPHQL_ALLOWED_ORIGINS || '*')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.use(cors({ origin: origins.length === 1 && origins[0] === '*' ? '*' : origins }));
app.use(express.json({ limit: '1mb' }));

app.get('/', (_req, res) => {
  res.json({
    name: 'E-commerce GraphQL API',
    endpoint: '/graphql',
    health: '/health',
    mutation: 'addReview (requiere JWT)',
    query: 'getReviewsByProduct'
  });
});

app.get('/health', async (_req, res) => {
  let mongoStatus = 'up';
  let postgresStatus = 'up';
  try {
    const db = await getMongo();
    await db.command({ ping: 1 });
  } catch (_) {
    mongoStatus = mongoError ? `down: ${mongoError}` : 'down';
  }
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    postgresStatus = `down: ${error.message}`;
  }
  const ok = mongoStatus === 'up' && postgresStatus === 'up';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    service: 'graphql',
    mongodb: mongoStatus,
    postgresql: postgresStatus
  });
});

const server = new ApolloServer({
  typeDefs,
  resolvers,
  introspection: process.env.NODE_ENV !== 'production' || String(process.env.GRAPHQL_INTROSPECTION || 'true') === 'true',
  includeStacktraceInErrorResponses: process.env.NODE_ENV !== 'production',
  formatError: (formatted) => ({
    message: formatted.message,
    code: formatted.extensions?.code || 'GRAPHQL_ERROR',
    path: formatted.path
  })
});

await server.start();

app.use(
  '/graphql',
  expressMiddleware(server, {
    context: async ({ req }) => {
      const { actor, error } = actorFromRequest(req);
      return { req, actor, authError: error };
    }
  })
);

const httpServer = app.listen(PORT, () => {
  console.log(`[graphql] escuchando en http://0.0.0.0:${PORT}/graphql`);
  console.log(`[graphql] salud: http://0.0.0.0:${PORT}/health`);
});

async function shutdown(signal) {
  console.log(`[graphql] ${signal}: cerrando`);
  await server.stop().catch(() => {});
  httpServer.close(() => process.exit(0));
  await pool.end().catch(() => {});
  if (mongoClient) await mongoClient.close().catch(() => {});
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
