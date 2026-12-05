import type { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// Daily point-in-time snapshots of the SQLite database.
// `VACUUM INTO` writes a consistent, compacted copy while the app keeps serving (WAL mode),
// so there is no need to stop the server. Snapshots live beside the database on the volume:
// that protects against bad deletes, bugs and corruption, but NOT against losing the volume
// itself — copy them off-site for that.

const DAY_MS = 24 * 60 * 60 * 1000;
const PREFIX = 'tempo-';
const SUFFIX = '.db';

export interface BackupOptions {
  dir: string;
  keep: number;
}

function listBackups(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(PREFIX) && name.endsWith(SUFFIX))
    .sort(); // ISO timestamps in the name sort chronologically
}

export function createBackup(db: DatabaseSync, { dir, keep }: BackupOptions): string {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `${PREFIX}${stamp}${SUFFIX}`);
  db.prepare('VACUUM INTO ?').run(target);

  const existing = listBackups(dir);
  for (const old of existing.slice(0, Math.max(0, existing.length - keep))) {
    fs.rmSync(path.join(dir, old), { force: true });
  }
  return target;
}

function latestBackupAge(dir: string): number {
  const latest = listBackups(dir).at(-1);
  if (!latest) return Infinity;
  return Date.now() - fs.statSync(path.join(dir, latest)).mtimeMs;
}

/** Takes a snapshot now if the newest one is over a day old, then one every 24 hours. */
export function scheduleBackups(db: DatabaseSync, options: BackupOptions): void {
  const run = () => {
    try {
      const file = createBackup(db, options);
      console.log(`[tempo] Database backup written: ${path.basename(file)}`);
    } catch (error) {
      console.error('[tempo] Database backup FAILED', error);
    }
  };
  if (latestBackupAge(options.dir) > DAY_MS) run();
  setInterval(run, DAY_MS).unref();
}
