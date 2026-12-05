/**
 * Uptime monitor for Tempo, run by the Worker's cron every 5 minutes.
 * Emails ALERT_TO only when something changes: once when a problem starts, once when it clears.
 * State lives in KV under "monitor:state" and is written only on change (KV free tier: 1,000 writes/day).
 *
 * Blind spot, by design of a single relay: if Gmail itself is what broke, the alert email cannot go out either.
 */
export interface MonitorEnv {
  API_URL: string; // e.g. https://tempo-api-production-0850.up.railway.app (wrangler.toml [vars])
  ALERT_TO: string; // secret: where alerts go
  MAILER_SECRET: string;
  BACKUPS: KVNamespace;
}

type Problems = Record<string, string>; // problem key -> human description
interface State { open: Record<string, { since: string; text: string }>; apiFails: number }

const HOUR = 3600_000;
const STALE_BACKUP_MS = 26 * HOUR; // daily job + 2h slack
const API_FAILS_BEFORE_ALERT = 2; // two checks in a row (~10 min) so a redeploy blip is not an alert
const STATE_KEY = 'monitor:state';

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const age = (iso: string | null | undefined) => (iso ? Date.now() - Date.parse(iso) : Infinity);
const hours = (ms: number) => (Number.isFinite(ms) ? `${Math.round(ms / HOUR)}h ago` : 'never');

/** Newest off-site copy, read straight from KV, so it does not depend on the API telling the truth. */
async function newestOffsite(env: MonitorEnv): Promise<string | null> {
  let newest: string | null = null;
  let cursor: string | undefined;
  do {
    const page = await env.BACKUPS.list({ prefix: 'tempo-', cursor });
    for (const k of page.keys) {
      // tempo-2026-12-05T15-22-38-114Z.db.gz@<sha256>  ->  2026-12-05T15:22:38.114Z
      const m = k.name.match(/^tempo-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
      if (!m) continue;
      const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`;
      if (!newest || iso > newest) newest = iso;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return newest;
}

export async function runChecks(env: MonitorEnv, apiFails: number): Promise<{ problems: Problems; apiFails: number; report: Record<string, unknown> }> {
  const problems: Problems = {};
  const report: Record<string, unknown> = {};

  let apiUp = false;
  try {
    const h = (await getJson(`${env.API_URL}/api/health`)) as { ok?: boolean };
    apiUp = h.ok === true;
  } catch (e) {
    report.apiError = e instanceof Error ? e.message : 'error';
  }
  apiFails = apiUp ? 0 : apiFails + 1;
  report.apiUp = apiUp;
  if (apiFails >= API_FAILS_BEFORE_ALERT) problems.api_down = `The Tempo API is not answering (${apiFails} checks in a row).`;

  if (apiUp) {
    try {
      const s = (await getJson(`${env.API_URL}/api/health/status`, { authorization: `Bearer ${env.MAILER_SECRET}` })) as {
        database?: string; lastBackupAt?: string | null; emails24h?: Record<string, number>; lastEmail?: { status: string } | null;
      };
      report.status = s;
      if (s.database !== 'ok') problems.database = `The database check failed: ${String(s.database).slice(0, 120)}`;
      if (age(s.lastBackupAt) > STALE_BACKUP_MS) problems.backup_stale = `No new daily backup on the server (last one ${hours(age(s.lastBackupAt))}).`;
      const failed = s.emails24h?.failed ?? 0;
      if (s.lastEmail?.status === 'failed' && failed >= 2) problems.email_failing = `Emails are failing: ${failed} failed in the last 24h, including the most recent one.`;
    } catch (e) {
      problems.status_unreadable = `The API is up but its status report could not be read (${e instanceof Error ? e.message : 'error'}).`;
    }
  }

  const offsite = await newestOffsite(env);
  report.lastOffsiteAt = offsite;
  if (age(offsite) > STALE_BACKUP_MS) problems.offsite_stale = `No new off-site backup at Cloudflare (last one ${hours(age(offsite))}).`;

  return { problems, apiFails, report };
}

export async function monitor(env: MonitorEnv, send: (to: string, subject: string, text: string) => Promise<void>): Promise<void> {
  if (!env.ALERT_TO) return; // nowhere to send alerts yet: record nothing, so the first real alert is not swallowed
  const state: State = (await env.BACKUPS.get<State>(STATE_KEY, 'json')) ?? { open: {}, apiFails: 0 };
  const { problems, apiFails } = await runChecks(env, state.apiFails);
  const now = new Date().toISOString();

  const started = Object.keys(problems).filter((k) => !state.open[k]);
  const cleared = Object.keys(state.open).filter((k) => !problems[k]);

  const lines: string[] = [];
  for (const k of started) lines.push(`PROBLEM: ${problems[k]}`);
  for (const k of cleared) lines.push(`RESOLVED: ${state.open[k].text} (since ${state.open[k].since})`);

  if (lines.length && env.ALERT_TO) {
    const subject = started.length ? `Tempo alert: ${started.length} problem${started.length > 1 ? 's' : ''}` : 'Tempo recovered';
    const still = Object.keys(problems).filter((k) => !started.includes(k)).map((k) => `STILL OPEN: ${problems[k]}`);
    // A failed alert is retried on the next run: state is only saved after a successful send.
    await send(env.ALERT_TO, subject, [...lines, ...still, '', `Checked ${now} by the tempo-mailer Worker.`].join('\n'));
  }

  const open: State['open'] = {};
  for (const k of Object.keys(problems)) open[k] = state.open[k] ?? { since: now, text: problems[k] };
  const next: State = { open, apiFails };
  if (JSON.stringify(next) !== JSON.stringify(state)) await env.BACKUPS.put(STATE_KEY, JSON.stringify(next));
}
