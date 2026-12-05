import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

// Daily point-in-time snapshots of the SQLite database.
// `VACUUM INTO` writes a consistent, compacted copy while the app keeps serving (WAL mode),
// so there is no need to stop the server. Snapshots live beside the database on the volume:
// that protects against bad deletes, bugs and corruption, but NOT against losing the volume
// itself, so each snapshot is also copied off-site (see uploadOffsite).

const DAY_MS = 24 * 60 * 60 * 1000;
const PREFIX = 'tempo-';
const SUFFIX = '.db';
const UPLOADED = '.uploaded'; // marker written next to a snapshot once the off-site copy is confirmed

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
    fs.rmSync(path.join(dir, old + UPLOADED), { force: true });
  }
  return target;
}

function latestBackupAge(dir: string): number {
  const latest = listBackups(dir).at(-1);
  if (!latest) return Infinity;
  return Date.now() - fs.statSync(path.join(dir, latest)).mtimeMs;
}

/**
 * Off-site copy: gzip the snapshot and send it to the Cloudflare Worker, which stores it in Workers KV
 * for 30 days. The Worker checks the SHA-256 we send, so a truncated upload is rejected, not stored.
 * Uses the mail relay's URL and shared secret (BACKUP_UPLOAD_URL overrides the URL).
 */
export async function uploadOffsite(file: string): Promise<boolean> {
  const base = process.env.BACKUP_UPLOAD_URL || (process.env.MAILER_URL ? new URL('/backup/', process.env.MAILER_URL).toString() : '');
  const secret = process.env.MAILER_SECRET;
  if (!base || !secret) {
    console.warn('[tempo] Off-site backup skipped: MAILER_URL/MAILER_SECRET not set.');
    return false;
  }
  const body = zlib.gzipSync(fs.readFileSync(file), { level: 9 });
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const name = `${path.basename(file)}.gz`;
  const res = await fetch(new URL(encodeURIComponent(name), base), {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/gzip', 'x-sha256': sha256 },
    body,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`upload returned ${res.status}`);
  const stored = (await res.json()) as { key?: string; sha256?: string };
  if (stored.sha256 !== sha256) throw new Error('off-site copy checksum does not match the local snapshot');
  fs.writeFileSync(file + UPLOADED, `${new Date().toISOString()} ${sha256}\n`);
  console.log(`[tempo] Off-site backup stored: ${name} (${body.length} bytes gzipped)`);
  return true;
}

async function uploadQuietly(file: string): Promise<void> {
  try {
    await uploadOffsite(file);
  } catch (error) {
    console.error('[tempo] Off-site backup FAILED (will retry on next start or next daily run)', error);
  }
}

/** Takes a snapshot now if the newest one is over a day old, then one every 24 hours; each is copied off-site. */
export function scheduleBackups(db: DatabaseSync, options: BackupOptions): void {
  const run = () => {
    try {
      const file = createBackup(db, options);
      console.log(`[tempo] Database backup written: ${path.basename(file)}`);
      void uploadQuietly(file);
    } catch (error) {
      console.error('[tempo] Database backup FAILED', error);
    }
  };
  if (latestBackupAge(options.dir) > DAY_MS) {
    run();
  } else {
    // Self-healing: if the newest snapshot never made it off-site (e.g. the Worker was down), send it now.
    const latest = listBackups(options.dir).at(-1);
    if (latest && !fs.existsSync(path.join(options.dir, latest + UPLOADED))) void uploadQuietly(path.join(options.dir, latest));
  }
  setInterval(run, DAY_MS).unref();
}
