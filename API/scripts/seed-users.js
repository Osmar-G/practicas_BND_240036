'use strict';

/**
 * Crea (o actualiza) una cuenta de demostracion por cada rol del sistema.
 * Requiere que el esquema y la migracion 01_api_migration.sql ya se hayan aplicado.
 *
 * Uso:
 *   SEED_PASSWORD=MiClaveSegura npm run seed:users
 */
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');
const pg = require('../src/db/postgres');

const PASSWORD = process.env.SEED_PASSWORD || 'Demo1234!';
const ACCOUNTS = [
  { role: 'superadmin', email: 'superadmin@demo.mx', nick: 'superadmin', given_names: 'Super', family_names: 'Admin' },
  { role: 'admin', email: 'admin@demo.mx', nick: 'admin', given_names: 'Ana', family_names: 'Administradora' },
  { role: 'seller', email: 'seller@demo.mx', nick: 'seller', given_names: 'Sergio', family_names: 'Vendedor' },
  { role: 'buyer', email: 'buyer@demo.mx', nick: 'buyer', given_names: 'Beatriz', family_names: 'Compradora' },
  { role: 'support', email: 'support@demo.mx', nick: 'support', given_names: 'Sofia', family_names: 'Soporte' },
  { role: 'common', email: 'common@demo.mx', nick: 'common', given_names: 'Carlos', family_names: 'Comun' }
];

async function main() {
  if (PASSWORD.length < 8) throw new Error('SEED_PASSWORD debe tener al menos 8 caracteres');
  const hash = await bcrypt.hash(PASSWORD, env.auth.bcryptRounds);

  for (const account of ACCOUNTS) {
    const user = await pg.query(
      `INSERT INTO "db_users" ("email", "nick", "password", "role", "creation_date", "status")
       VALUES (lower($1), $2, $3, $4, CURRENT_TIMESTAMP, true)
       ON CONFLICT ("email") DO UPDATE
         SET "nick" = EXCLUDED."nick", "password" = EXCLUDED."password",
             "role" = EXCLUDED."role", "status" = true, "last_update" = CURRENT_TIMESTAMP
       RETURNING "ID", "email", "nick", "role"`,
      [account.email, account.nick, hash, account.role]
    );
    const row = user.rows[0];

    await pg.query(
      `INSERT INTO "tb_people"
         ("user_ID", "courtesy_title", "given_names", "family_names", "gender", "country_code", "status", "creation_date", "last_update")
       VALUES ($1, NULL, $2, $3, 'Prefiero no decirlo', 'MX', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT ("user_ID") DO UPDATE
         SET "given_names" = EXCLUDED."given_names", "family_names" = EXCLUDED."family_names", "last_update" = CURRENT_TIMESTAMP`,
      [row.ID, account.given_names, account.family_names]
    );
    console.log(`[seed] ${row.role.padEnd(10)} ${row.email} (ID ${row.ID})`);
  }

  console.log('\nCuentas creadas. Contrasena temporal:', PASSWORD);
  console.log('Cambia estas credenciales antes de exponer el servicio.');
}

main()
  .then(() => pg.close())
  .catch(async (error) => {
    console.error('[seed] error:', error.message);
    try {
      await pg.close();
    } catch (_) {
      /* ignore */
    }
    process.exit(1);
  });
