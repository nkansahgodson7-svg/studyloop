import { applySchema, getDb } from '../db';

/**
 * Runs as `prebuild`, so every Vercel build would otherwise migrate whatever
 * database its environment points at, including preview builds of unfinished
 * branches. Only production builds (and local/CI runs outside Vercel) migrate
 * by default; set MIGRATE_ON_PREVIEW=1 for a preview that has its own database.
 */
export function shouldMigrate(env: Record<string, string | undefined> = process.env): boolean {
  const vercelEnv = env.VERCEL_ENV;
  if (!vercelEnv || vercelEnv === 'production') return true;
  return env.MIGRATE_ON_PREVIEW === '1';
}

async function main(): Promise<void> {
  if (!shouldMigrate()) {
    console.log(
      `Skipping database migration for VERCEL_ENV=${process.env.VERCEL_ENV}. ` +
        'Set MIGRATE_ON_PREVIEW=1 if this deployment has its own database.'
    );
    return;
  }
  const db = getDb();
  await applySchema(db);
  await db.close();
}

// Run only as a script, not when imported (e.g. by tests).
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
