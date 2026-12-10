// ============================================================================
// 01_users_roles.js · Usuarios y roles tecnicos de MongoDB
//
// Se ejecuta con mongosh como administrador:
//   docker exec -i mongodb mongosh -u <root> -p <clave> \
//     --authenticationDatabase admin < mongodb/01_users_roles.js
//
// Crea cuentas de minimo privilegio para la API REST y el servicio GraphQL.
// No crea las cuentas de negocio: los siete roles de negocio viven en
// PostgreSQL (db_users.role) y se documentan en docs/roles.md.
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const appUser = process.env.MONGO_APP_USER || 'api_ecommerce';
const appPassword = process.env.MONGO_APP_PASSWORD || 'cambia-esta-clave-api';
const graphqlUser = process.env.MONGO_GRAPHQL_USER || 'graphql_ecommerce';
const graphqlPassword = process.env.MONGO_GRAPHQL_PASSWORD || 'cambia-esta-clave-graphql';
const reportsUser = process.env.MONGO_REPORTS_USER || 'reports_ecommerce';
const reportsPassword = process.env.MONGO_REPORTS_PASSWORD || 'cambia-esta-clave-reportes';
const createDemoUsers = String(process.env.MONGO_CREATE_ROLE_USERS || 'false') === 'true';

const target = db.getSiblingDB(targetDb);
const admin = db.getSiblingDB('admin');

print(`Base objetivo: ${targetDb}`);

// Rol de solo lectura para reportes y auditoria.
try {
  target.createRole({
    role: 'ecommerceReadOnly',
    roles: [],
    privileges: [
      {
        resource: { db: targetDb, collection: '' },
        actions: ['find', 'listCollections', 'listIndexes', 'collStats', 'dbStats']
      }
    ]
  });
  print('Rol ecommerceReadOnly creado');
} catch (error) {
  print(`Rol ecommerceReadOnly ya existe o no se pudo crear: ${error.message}`);
}

// Rol de escritura limitada para GraphQL: resenas y bitacora.
try {
  target.createRole({
    role: 'graphqlReviewsWriter',
    roles: [],
    privileges: [
      {
        resource: { db: targetDb, collection: 'col_products_reviews' },
        actions: ['find', 'insert', 'update', 'createIndex', 'listIndexes']
      },
      {
        resource: { db: targetDb, collection: 'col_logs' },
        actions: ['find', 'insert', 'createIndex']
      }
    ]
  });
  print('Rol graphqlReviewsWriter creado');
} catch (error) {
  print(`Rol graphqlReviewsWriter ya existe o no se pudo crear: ${error.message}`);
}

function upsertUser(username, password, roles) {
  const exists = target.getUser(username);
  if (exists) {
    target.updateUser(username, { pwd: password, roles });
    print(`Usuario ${username} actualizado`);
  } else {
    target.createUser({ user: username, pwd: password, roles });
    print(`Usuario ${username} creado`);
  }
}

upsertUser(appUser, appPassword, [{ role: 'readWrite', db: targetDb }]);
upsertUser(graphqlUser, graphqlPassword, [{ role: 'graphqlReviewsWriter', db: targetDb }]);
upsertUser(reportsUser, reportsPassword, [{ role: 'ecommerceReadOnly', db: targetDb }]);

if (createDemoUsers) {
  // Cuentas de demostracion por rol de negocio. No las usa la API: sirven
  // para demostrar privilegios diferenciados desde mongosh.
  const demoPassword = process.env.MONGO_ROLE_PASSWORD || 'Demo1234!';
  const demo = [
    ['u_superadmin', [{ role: 'readWrite', db: targetDb }, { role: 'dbAdmin', db: targetDb }]],
    ['u_admin', [{ role: 'readWrite', db: targetDb }]],
    ['u_seller', [{ role: 'readWrite', db: targetDb }]],
    ['u_buyer', [{ role: 'readWrite', db: targetDb }]],
    ['u_support', [{ role: 'ecommerceReadOnly', db: targetDb }]],
    ['u_common', [{ role: 'ecommerceReadOnly', db: targetDb }]],
    ['u_not_registered', [{ role: 'ecommerceReadOnly', db: targetDb }]]
  ];
  demo.forEach(([username, roles]) => upsertUser(username, demoPassword, roles));
}

print('Usuarios tecnicos configurados. Usa authSource=admin solo si el usuario se creo en admin.');
