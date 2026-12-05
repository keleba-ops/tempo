import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response } from 'express';

/**
 * Private status for the uptime monitor (the tempo-mailer Worker's 5-minute cron).
 * Counts and timestamps only: no names, emails or booking details ever leave through here.
 * Guarded by the same shared secret the Worker already uses (MAILER_SECRET).
 */
export function statusReport(db: DatabaseSync, backupDir: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const emails = db
    .prepare(`SELECT status, COUNT(*) n FROM email_outbox WHERE created_at >= ? GROUP BY status`)
    .all(since) as { status: string; n: number }[];
  const last = db.prepare(`SELECT status, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 1`).get() as
    | { status: string; created_at: string }
    | undefined;

  const newest = (suffix: string): string | null => {
    let best = 0;
    try {
      for (const f of fs.readdirSync(backupDir)) {
        if (f.startsWith('tempo-') && f.endsWith(suffix)) best = Math.max(best, fs.statSync(path.join(backupDir, f)).mtimeMs);
      }
    } catch {
      return null;
    }
    return best ? new Date(best).toISOString() : null;
  };

  return {
    ok: true,
    time: new Date().toISOString(),
    database: (db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check,
    emails24h: Object.fromEntries(emails.map((e) => [e.status, e.n])),
    lastEmail: last ? { status: last.status, at: last.created_at } : null,
    lastBackupAt: newest('.db'),
    lastOffsiteAt: newest('.db.uploaded'),
  };
}

export function statusHandler(db: DatabaseSync, backupDir: string) {
  return (req: Request, res: Response) => {
    const secret = process.env.MAILER_SECRET ?? '';
    const given = Buffer.from(req.get('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (!secret || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      res.json(statusReport(db, backupDir));
    } catch (error) {
      res.status(500).json({ ok: false, error: error instanceof Error ? error.name : 'error' });
    }
  };
}
