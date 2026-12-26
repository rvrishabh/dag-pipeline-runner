import { Client } from 'pg';
import { migrate, startPostgres } from '../../scripts/postgres';

/** One server for the whole run, with a migrated database that tests copy. */
export default async function globalSetup() {
  const server = await startPostgres();
  const admin = new Client({ connectionString: server.urlFor('postgres') });
  await admin.connect();
  await admin.query('CREATE DATABASE test_template');
  await admin.end();
  migrate(server.urlFor('test_template'));

  process.env.TEST_POSTGRES_URL = server.urlFor('postgres');
  // Checked when the app's config module is imported. Tests then replace it.
  process.env.DATABASE_URL = server.urlFor('postgres');
  (globalThis as Record<string, unknown>).__POSTGRES__ = server;
}
