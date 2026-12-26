import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

/** Each test file gets its own database, so files can run in parallel. */
export async function createTestDatabase() {
  const adminUrl = process.env.TEST_POSTGRES_URL!;
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const run = async (sql: string) => {
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    // Serialises copies: Postgres refuses to copy a template that is in use.
    await admin.query('SELECT pg_advisory_lock(1)');
    await admin.query(sql);
    await admin.end();
  };
  await run(`CREATE DATABASE ${name} TEMPLATE test_template`);
  // Not UTC on purpose: the app must not depend on the server's time zone.
  await run(`ALTER DATABASE ${name} SET timezone = 'Asia/Kolkata'`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return { url: url.toString(), drop: () => run(`DROP DATABASE ${name} WITH (FORCE)`) };
}
