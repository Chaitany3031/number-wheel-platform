import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresDbClient } from '../db/dbClient.js';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');

async function main() {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL must be set to run PostgreSQL migrations');
  }
  const db = new PostgresDbClient(env.databaseUrl);
  try {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS public._app_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const already = await db.get(
        'SELECT filename FROM public._app_migrations WHERE filename = ?',
        [file]
      );
      if (already) {
        console.log(`[migrate:pg] Skipping already applied: ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`[migrate:pg] Applying ${file}...`);
      await db.exec(sql);
      await db.run('INSERT INTO public._app_migrations (filename) VALUES (?)', [file]);
      console.log(`[migrate:pg] Applied ${file}`);
    }

    const seedPath = path.join(repoRoot, 'supabase', 'seed.sql');
    if (fs.existsSync(seedPath)) {
      console.log('[migrate:pg] Applying idempotent non-user seed.sql...');
      await db.exec(fs.readFileSync(seedPath, 'utf8'));
    }
    console.log('[migrate:pg] PostgreSQL migration complete.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[migrate:pg] Migration failed:', err);
  process.exit(1);
});
