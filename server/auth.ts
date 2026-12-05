import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Role, User } from '../shared/types.js';
import { nowIso, uid } from './utils.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
    sessionToken?: string;
  }
}

export const SESSION_COOKIE = 'tempo_session';
const SESSION_DAYS = 30;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, digest] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !digest) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(digest, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function tokenHash(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  email_notifications: number;
  in_app_notifications: number;
  phone: string;
  address: string;
  city: string;
  must_change_password: number;
  business_id: string | null;
  business_slug: string | null;
}

const USER_SELECT = `
  SELECT u.*, b.id AS business_id, b.slug AS business_slug
  FROM users u
  LEFT JOIN businesses b ON b.owner_id = u.id
`;

/** Admins are configured on the server (ADMIN_EMAILS, comma-separated), never granted from inside the app. */
export function isAdminEmail(email: string): boolean {
  const list = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim()).filter(Boolean);
}

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    emailNotifications: Boolean(row.email_notifications),
    inAppNotifications: Boolean(row.in_app_notifications),
    phone: row.phone,
    address: row.address,
    city: row.city,
    mustChangePassword: Boolean(row.must_change_password),
    ...(row.business_id ? { businessId: row.business_id, businessSlug: row.business_slug ?? undefined } : {}),
  };
}

export function findUserByEmail(db: DatabaseSync, email: string): UserRow | undefined {
  return db.prepare(`${USER_SELECT} WHERE u.email = ? COLLATE NOCASE`).get(email.trim()) as UserRow | undefined;
}

export function findUserById(db: DatabaseSync, id: string): UserRow | undefined {
  return db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(id) as UserRow | undefined;
}

export function createSession(db: DatabaseSync, userId: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(
    uid(),
    userId,
    tokenHash(token),
    expiresAt,
    nowIso(),
  );
  // Keep only the 10 most recent sessions per user and drop anything expired.
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  db.prepare(
    'DELETE FROM sessions WHERE user_id = ? AND id NOT IN (SELECT id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10)',
  ).run(userId, userId);
  return token;
}

/** Signs the user out everywhere except the session making the request (used after a password change). */
export function destroyOtherSessions(db: DatabaseSync, userId: string, keepToken: string | undefined): void {
  if (keepToken) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, tokenHash(keepToken));
  else db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

/** Readable one-time password, e.g. K7QM-9XTD-R2WH. Unambiguous alphabet (no 0/O/1/I/L). */
export function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const group = () => Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

export const ADMIN_SESSION_HOURS = 12;

/** Gives one session admin rights for ADMIN_SESSION_HOURS (after the emailed code is checked). */
export function grantAdminSession(db: DatabaseSync, token: string): void {
  const until = new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000).toISOString();
  db.prepare('UPDATE sessions SET admin_until = ? WHERE token_hash = ?').run(until, tokenHash(token));
}

export function destroySession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: process.env.CORS_ORIGIN ? 'none' : 'lax',
    secure: Boolean(process.env.CORS_ORIGIN) || (process.env.NODE_ENV === 'production' && process.env.APP_URL?.startsWith('https')),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function attachUser(db: DatabaseSync) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    // Cookie for same-origin use; Bearer token for the cross-origin PWA (Safari blocks third-party cookies).
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : undefined;
    const token = bearer || req.cookies?.[SESSION_COOKIE];
    if (!token) return next();
    const row = db
      .prepare(
        `${USER_SELECT}
         JOIN sessions s ON s.user_id = u.id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(tokenHash(token), nowIso()) as UserRow | undefined;
    if (row) {
      req.user = mapUser(row);
      req.sessionToken = token;
      // Admin rights need both: the email is on ADMIN_EMAILS now, and this session passed the two-step admin sign-in
      // recently. A PIN alone (any sign-in on the normal page) never grants them.
      const s = db.prepare('SELECT admin_until FROM sessions WHERE token_hash = ?').get(tokenHash(token)) as { admin_until: string | null };
      if (s.admin_until && s.admin_until > nowIso() && isAdminEmail(row.email)) req.user.isAdmin = true;
    } else {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    const err = new Error('Please sign in to continue.') as Error & { status: number };
    err.status = 401;
    return next(err);
  }
  next();
}

export function requireCustomer(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    const err = new Error('Please sign in to continue.') as Error & { status: number };
    err.status = 401;
    return next(err);
  }
  if (req.user.role !== 'customer') {
    const err = new Error('This action is for customer accounts.') as Error & { status: number };
    err.status = 403;
    return next(err);
  }
  next();
}

export function requireOwner(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    const err = new Error('Please sign in to continue.') as Error & { status: number };
    err.status = 401;
    return next(err);
  }
  if (req.user.role !== 'owner') {
    const err = new Error('This action is for business owners.') as Error & { status: number };
    err.status = 403;
    return next(err);
  }
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  // isAdmin is set per request in attachUser (live ADMIN_EMAILS + an admin-verified session). Everyone else,
  // signed in or not, gets "not found", so the API does not confirm that an admin area exists.
  if (!req.user?.isAdmin) {
    const err = new Error('Not found') as Error & { status: number };
    err.status = 404;
    return next(err);
  }
  next();
}
