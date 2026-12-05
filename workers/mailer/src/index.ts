import { WorkerMailer } from 'worker-mailer';
import { monitor, runChecks, type MonitorEnv } from './monitor';

interface Env extends MonitorEnv {
  SMTP_USER: string;
  SMTP_PASS: string;
  MAILER_SECRET: string;
  BACKUPS: KVNamespace;
  BACKUP_SIGNING_PUBLIC_KEY: string; // base64 SPKI DER, not secret (wrangler.toml [vars])
}

const BACKUP_TTL_SECONDS = 30 * 24 * 60 * 60; // KV deletes each copy after 30 days
const BACKUP_MAX_BYTES = 24 * 1024 * 1024; // KV values are capped at 25 MiB
const BACKUP_NAME = /^tempo-[0-9TZ-]+\.db\.gz$/;

/**
 * Off-site backup sink. Write-only on purpose: the shared secret can add a backup but never read one back,
 * so a leaked secret exposes no data. Restore with your own Cloudflare login:
 *   npx wrangler kv key list --binding BACKUPS --remote
 *   npx wrangler kv key get <name> --binding BACKUPS --remote > backup.db.gz
 */
function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

async function validSignature(env: Env, message: string, signature: string): Promise<boolean> {
  if (!env.BACKUP_SIGNING_PUBLIC_KEY || !signature || signature.length > 200) return false;
  try {
    const key = await crypto.subtle.importKey('spki', fromBase64(env.BACKUP_SIGNING_PUBLIC_KEY), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, fromBase64(signature), new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

async function storeBackup(request: Request, env: Env, name: string): Promise<Response> {
  if (!BACKUP_NAME.test(name)) return new Response('Bad name', { status: 400 });
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > BACKUP_MAX_BYTES) return new Response('Bad size', { status: 413 });
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const expected = request.headers.get('x-sha256');
  if (!expected) return new Response('Checksum required', { status: 400 });
  if (expected !== sha256) return new Response('Checksum mismatch', { status: 422 });
  // Only the Tempo server holds the Ed25519 private key, so only its uploads carry a valid signature.
  // This is what stops a holder of the shared secret from planting a forged backup.
  const signature = request.headers.get('x-signature') ?? '';
  if (!(await validSignature(env, `${name}\n${sha256}`, signature))) return new Response('Bad signature', { status: 403 });
  // Content-addressed key: the Worker appends the hash it computed itself. Different bytes always land
  // under a different key, so no write (racing or not) can replace an existing backup; re-sending the
  // same bytes rewrites identical content. At restore, sha256 of the file must equal the key's suffix.
  const key = `${name}@${sha256}`;
  await env.BACKUPS.put(key, bytes, {
    expirationTtl: BACKUP_TTL_SECONDS,
    metadata: { bytes: bytes.byteLength, sha256, signature, storedAt: new Date().toISOString() },
  });
  return Response.json({ ok: true, key, bytes: bytes.byteLength, sha256 });
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

/**
 * Relays Tempo's transactional email through Gmail over HTTPS, because Railway blocks outbound SMTP.
 * Only accepts a shared-secret bearer token, sends from one fixed address, and one recipient per call.
 */
async function sendMail(env: Env, to: string, subject: string, text: string, html?: string): Promise<void> {
  await WorkerMailer.send(
    {
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      startTls: true,
      credentials: { username: env.SMTP_USER, password: env.SMTP_PASS },
      authType: 'plain',
    },
    { from: { name: 'Tempo', email: env.SMTP_USER }, to: { email: to }, subject, text, ...(html ? { html } : {}) },
  );
}

export default {
  // Uptime monitor (wrangler.toml [triggers]).
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(monitor(env, (to, subject, text) => sendMail(env, to, subject, text)));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const auth = request.headers.get('authorization') ?? '';
    if (!env.MAILER_SECRET || !safeEqual(auth, `Bearer ${env.MAILER_SECRET}`)) return new Response('Unauthorized', { status: 401 });

    const path = new URL(request.url).pathname;
    if (path.startsWith('/backup/')) return storeBackup(request, env, decodeURIComponent(path.slice('/backup/'.length)));
    // Run the monitor's checks now and show the result (no state change). ?test-alert=1 also sends a test email to ALERT_TO.
    if (path === '/monitor/check') {
      const result = await runChecks(env, 0);
      if (new URL(request.url).searchParams.get('test-alert') === '1') {
        await sendMail(env, env.ALERT_TO, 'Tempo monitor: test alert', `This is a test. Monitoring is set up and can reach you.\n\nCurrent problems: ${Object.values(result.problems).join(' | ') || 'none'}`);
      }
      return Response.json({ problems: result.problems, report: result.report });
    }

    if (Number(request.headers.get('content-length') ?? 0) > 200_000) return new Response('Too large', { status: 413 });

    let body: { to?: string; subject?: string; html?: string; text?: string };
    try { body = await request.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
    const { to, subject, html, text } = body;
    if (typeof to !== 'string' || !EMAIL.test(to) || to.length > 200) return new Response('Bad recipient', { status: 400 });
    if (typeof subject !== 'string' || !subject || subject.length > 200 || /[\r\n]/.test(subject)) return new Response('Bad subject', { status: 400 });
    if (typeof html !== 'string' || typeof text !== 'string') return new Response('Bad body', { status: 400 });

    try {
      await sendMail(env, to, subject, text, html);
      return Response.json({ ok: true });
    } catch (err) {
      // No recipient or message content in the error returned to the caller.
      console.error('mail send failed', err instanceof Error ? err.name : 'error');
      return new Response('Send failed', { status: 502 });
    }
  },
};
