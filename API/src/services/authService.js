'use strict';

const bcrypt = require('bcryptjs');
const env = require('../config/env');
const pg = require('../db/postgres');
const repo = require('../db/repo');
const audit = require('../lib/audit');
const { signToken } = require('../middleware/auth');
const { badRequest, unauthorized, conflict, unprocessable } = require('../lib/httpError');

const PUBLIC_ROLE = 'common';

function sanitizeUser(row) {
  if (!row) return null;
  const { password, ...rest } = row;
  return rest;
}

async function findByIdentifier(identifier) {
  const result = await pg.query(
    `SELECT * FROM "db_users"
     WHERE lower("email") = lower($1) OR "nick" = $1
     ORDER BY "ID" LIMIT 1`,
    [String(identifier || '').trim()]
  );
  return result.rows[0] || null;
}

async function findById(id) {
  const result = await pg.query('SELECT * FROM "db_users" WHERE "ID" = $1 LIMIT 1', [id]);
  return result.rows[0] || null;
}

async function findPersonByUser(userId) {
  const result = await pg.query('SELECT * FROM "tb_people" WHERE "user_ID" = $1 LIMIT 1', [userId]);
  return result.rows[0] || null;
}

async function hashPassword(password) {
  const text = String(password || '');
  if (text.length < 8) throw unprocessable('La contrasena debe tener al menos 8 caracteres');
  if (text.length > 100) throw unprocessable('La contrasena excede la longitud permitida');
  return bcrypt.hash(text, env.auth.bcryptRounds);
}

async function verifyPassword(plain, stored) {
  const value = String(stored || '');
  if (value.startsWith('$2a$') || value.startsWith('$2b$') || value.startsWith('$2y$')) {
    return bcrypt.compare(String(plain || ''), value);
  }
  if (!env.auth.allowLegacyPasswords) return false;
  return String(plain || '') === value;
}

async function register({ email, nick, password, person = {} }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanNick = String(nick || '').trim();

  if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw unprocessable('El correo electronico no es valido');
  }
  if (!cleanNick || cleanNick.length < 3) {
    throw unprocessable('El nick debe tener al menos 3 caracteres');
  }
  if (!person.given_names || !String(person.given_names).trim()) {
    throw unprocessable('El nombre (given_names) es obligatorio');
  }

  const duplicate = await pg.query(
    'SELECT "ID" FROM "db_users" WHERE lower("email") = lower($1) OR "nick" = $1 LIMIT 1',
    [cleanEmail]
  );
  if (duplicate.rowCount) throw conflict('Ya existe una cuenta con ese correo o nick');

  const passwordHash = await hashPassword(password);

  const created = await pg.withTransaction(async (client) => {
    const userResult = await client.query(
      `INSERT INTO "db_users" ("email", "nick", "password", "creation_date", "status")
       VALUES (lower($1), $2, $3, CURRENT_TIMESTAMP, true)
       RETURNING "ID", "email", "nick", "creation_date", "status"`,
      [cleanEmail, cleanNick, passwordHash]
    );
    const user = userResult.rows[0];

    const personResult = await client.query(
      `INSERT INTO "tb_people"
         ("user_ID", "courtesy_title", "given_names", "family_names", "birth_date", "gender", "country_code", "phone", "status", "creation_date", "last_update")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        user.ID,
        person.courtesy_title || null,
        String(person.given_names).trim(),
        person.family_names || null,
        person.birth_date || null,
        person.gender || 'Prefiero no decirlo',
        person.country_code || 'MX',
        person.phone || null
      ]
    );

    await audit.sqlEvent({
      table: 'db_users',
      operation: 'Create',
      recordId: user.ID,
      description: 'Registro publico de cuenta (rol common forzado)',
      after: sanitizeUser({ ...user, password: '[REDACTED]' }),
      client,
      source: 'auth'
    });

    return { user, person: personResult.rows[0] };
  });

  await audit.nosqlEvent({
    collection: 'auth',
    operation: 'Register',
    recordId: created.user.ID,
    description: 'Alta de cuenta publica',
    after: { id: created.user.ID, email: created.user.email, role: PUBLIC_ROLE }
  });

  return {
    user: { ...created.user, role: PUBLIC_ROLE },
    person: created.person
  };
}

async function login({ identifier, email, nick, password, ip }) {
  const loginId = identifier || email || nick;
  if (!loginId || !password) throw badRequest('Debes enviar identifier (email o nick) y password');

  const user = await findByIdentifier(loginId);
  const valid = user ? await verifyPassword(password, user.password) : false;

  if (!user || !valid || user.status === false) {
    await audit.nosqlEvent({
      collection: 'auth',
      operation: 'Login',
      description: `Intento de login fallido para "${String(loginId).slice(0, 80)}"`,
      outcome: 'DENIED',
      success: false,
      engine: 'api',
      source: 'auth',
      httpStatus: 401
    });
    await audit.sqlEvent({
      table: 'db_users',
      operation: 'Read',
      description: `Intento de login fallido (${String(loginId).slice(0, 80)})`,
      outcome: 'DENIED',
      success: false,
      source: 'auth',
      httpStatus: 401
    });
    throw unauthorized('Credenciales invalidas');
  }

  // Rehash transparente si la contrasena venia de un esquema legado.
  let passwordUpdate = null;
  const stored = String(user.password || '');
  if (!stored.startsWith('$2a$') && !stored.startsWith('$2b$') && !stored.startsWith('$2y$')) {
    passwordUpdate = await hashPassword(password);
  }

  const updated = await pg.query(
    `UPDATE "db_users" SET "last_login" = CURRENT_TIMESTAMP${passwordUpdate ? ', "password" = $2' : ''}
     WHERE "ID" = $1 RETURNING "ID", "email", "nick", "role", "status", "last_login"`,
    passwordUpdate ? [user.ID, passwordUpdate] : [user.ID]
  );
  const safe = updated.rows[0];

  const token = signToken({ ID: safe.ID, email: safe.email, nick: safe.nick, role: safe.role || PUBLIC_ROLE });
  const decoded = require('jsonwebtoken').decode(token) || {};

  await audit.nosqlEvent({
    collection: 'auth',
    operation: 'Login',
    recordId: safe.ID,
    description: `Login exitoso de ${safe.nick} con rol ${safe.role}`,
    outcome: 'SUCCESS',
    success: true,
    engine: 'api',
    source: 'auth',
    httpStatus: 200
  });

  return {
    token,
    token_type: 'Bearer',
    expires_in: decoded.exp && decoded.iat ? decoded.exp - decoded.iat : null,
    user: {
      id: safe.ID,
      email: safe.email,
      nick: safe.nick,
      role: safe.role || PUBLIC_ROLE,
      last_login: safe.last_login
    }
  };
}

async function me(userId) {
  const user = await findById(userId);
  if (!user) throw unauthorized('La cuenta ya no existe');
  const person = await findPersonByUser(userId);
  return { user: sanitizeUser(user), person };
}

module.exports = {
  PUBLIC_ROLE,
  sanitizeUser,
  findByIdentifier,
  findById,
  findPersonByUser,
  hashPassword,
  verifyPassword,
  register,
  login,
  me
};
