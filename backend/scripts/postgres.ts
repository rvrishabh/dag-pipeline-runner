import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

export const BACKEND_DIR = join(__dirname, '..');

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/**
 * A real Postgres server without Docker or an installed database. Its data is
 * deleted when it stops, unless `keepIn` names a folder.
 */
export async function startPostgres(keepIn?: string) {
  const databaseDir = keepIn ?? mkdtempSync(join(tmpdir(), 'pipeline-pg-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: 'postgres',
    password: 'postgres',
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
  });
  if (!existsSync(join(databaseDir, 'PG_VERSION'))) await server.initialise();
  await server.start();
  return {
    urlFor: (database: string) => `postgresql://postgres:postgres@127.0.0.1:${port}/${database}`,
    async stop() {
      await server.stop();
      if (!keepIn) rmSync(databaseDir, { recursive: true, force: true });
    },
  };
}

export function migrate(databaseUrl: string) {
  execFileSync(
    process.execPath,
    [join(BACKEND_DIR, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      cwd: BACKEND_DIR,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    },
  );
}
