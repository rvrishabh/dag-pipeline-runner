import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { BACKEND_DIR, migrate, startPostgres } from './postgres';

const DATABASE = 'pipeline_runner';
const API_PORT = process.env.PORT ?? '3000';
const WORKERS = 2;

/** The whole system without Docker: Postgres, API, workers and web app. */
async function main() {
  const server = await startPostgres(join(BACKEND_DIR, '..', '.data', 'postgres'));
  const children: ChildProcess[] = [];
  let isStopping = false;

  const stop = async (exitCode: number) => {
    if (isStopping) return;
    isStopping = true;
    await Promise.all(
      children
        .filter((child) => child.exitCode === null && child.signalCode === null)
        .map((child) => new Promise((resolve) => child.once('exit', resolve).kill('SIGTERM'))),
    );
    await server.stop();
    process.exit(exitCode);
  };
  process.on('SIGINT', () => void stop(0));
  process.on('SIGTERM', () => void stop(0));

  try {
    const admin = new Client({ connectionString: server.urlFor('postgres') });
    await admin.connect();
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      DATABASE,
    ]);
    if (!rowCount) await admin.query(`CREATE DATABASE ${DATABASE}`);
    await admin.end();

    const env = { ...process.env, DATABASE_URL: server.urlFor(DATABASE), PORT: API_PORT };
    migrate(env.DATABASE_URL);
    const seed = spawnSync(process.execPath, ['dist/seed'], {
      cwd: BACKEND_DIR,
      env,
      stdio: 'inherit',
    });
    if (seed.status !== 0) throw new Error('Seeding failed');

    const start = (args: string[], cwd = BACKEND_DIR) => {
      const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
      child.once('exit', (code) => {
        if (!isStopping) console.error(`"${args.join(' ')}" stopped with code ${code}`);
      });
      children.push(child);
    };
    start(['dist/main']);
    for (let i = 0; i < WORKERS; i++) start(['dist/worker']);
    const frontend = join(BACKEND_DIR, '..', 'frontend');
    if (existsSync(join(frontend, 'dist'))) {
      start([join('node_modules', 'vite', 'bin', 'vite.js'), 'preview'], frontend);
    }
    console.log(`Database: ${env.DATABASE_URL}`);
  } catch (error) {
    console.error(error);
    await stop(1);
  }
}

void main();
