import type { DatabaseSync } from 'node:sqlite';
import type { BusinessStatus, User } from '../shared/types.js';
import { adminEmails, isAdminEmail } from './auth.js';
import { deliverEmail } from './email.js';
import { notifyUser } from './notifications.js';
import { ApiError, nowIso, uid } from './utils.js';

export type AdminAction = 'approve' | 'reject' | 'suspend' | 'reinstate';

/** Which status each action moves a business from and to. Anything else is refused. */
const TRANSITIONS: Record<AdminAction, { from: BusinessStatus[]; to: BusinessStatus; needsReason: boolean }> = {
  approve: { from: ['pending', 'rejected'], to: 'approved', needsReason: false },
  reject: { from: ['pending'], to: 'rejected', needsReason: true },
  suspend: { from: ['approved'], to: 'suspended', needsReason: true },
  reinstate: { from: ['suspended'], to: 'approved', needsReason: false },
};

const PAST: Record<AdminAction, string> = { approve: 'approved', reject: 'rejected', suspend: 'suspended', reinstate: 'reinstated' };

interface AdminBusinessRow {
  id: string;
  name: string;
  slug: string;
  category: string;
  tagline: string;
  description: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  status: BusinessStatus;
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  service_count: number;
  upcoming_bookings: number;
  total_bookings: number;
}

export function listBusinessesForAdmin(db: DatabaseSync, status: BusinessStatus | 'all') {
  const rows = db
    .prepare(
      `SELECT b.id, b.name, b.slug, b.category, b.tagline, b.description, b.address, b.city, b.phone, b.email,
         b.status, b.review_note, b.reviewed_at, b.created_at, b.owner_id, u.name AS owner_name, u.email AS owner_email,
         (SELECT COUNT(*) FROM services s WHERE s.business_id = b.id AND s.is_active = 1) AS service_count,
         (SELECT COUNT(*) FROM bookings bk WHERE bk.business_id = b.id AND bk.status IN ('pending','confirmed') AND bk.starts_at > ?) AS upcoming_bookings,
         (SELECT COUNT(*) FROM bookings bk WHERE bk.business_id = b.id) AS total_bookings
       FROM businesses b JOIN users u ON u.id = b.owner_id
       ${status === 'all' ? '' : 'WHERE b.status = ?'}
       ORDER BY CASE b.status WHEN 'pending' THEN 0 ELSE 1 END, b.created_at DESC`,
    )
    .all(...(status === 'all' ? [nowIso()] : [nowIso(), status])) as unknown as AdminBusinessRow[];

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    category: r.category,
    tagline: r.tagline,
    description: r.description,
    address: r.address,
    city: r.city,
    phone: r.phone,
    email: r.email,
    status: r.status,
    reviewNote: r.review_note,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
    owner: { id: r.owner_id, name: r.owner_name, email: r.owner_email },
    serviceCount: r.service_count,
    upcomingBookings: r.upcoming_bookings,
    totalBookings: r.total_bookings,
    // What a reviewer should look at before approving: a listing still on sign-up defaults is not ready.
    missing: [
      !r.address.trim() && 'address',
      !r.city.trim() && 'city',
      !r.phone.trim() && 'phone',
      r.description.trim().length < 20 && 'description',
      r.service_count === 0 && 'services',
    ].filter(Boolean) as string[],
  }));
}

export function adminOverview(db: DatabaseSync) {
  const n = (sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const byStatus = Object.fromEntries(
    (db.prepare('SELECT status, COUNT(*) n FROM businesses GROUP BY status').all() as { status: string; n: number }[]).map((r) => [r.status, r.n]),
  );
  return {
    businesses: { pending: byStatus.pending ?? 0, approved: byStatus.approved ?? 0, rejected: byStatus.rejected ?? 0, suspended: byStatus.suspended ?? 0 },
    owners: n("SELECT COUNT(*) n FROM users WHERE role = 'owner'"),
    customers: n("SELECT COUNT(*) n FROM users WHERE role = 'customer'"),
    newAccountsThisWeek: n('SELECT COUNT(*) n FROM users WHERE created_at >= ?', weekAgo),
    bookingsThisWeek: n('SELECT COUNT(*) n FROM bookings WHERE created_at >= ?', weekAgo),
    upcomingBookings: n("SELECT COUNT(*) n FROM bookings WHERE status IN ('pending','confirmed') AND starts_at > ?", nowIso()),
    failedEmails24h: n("SELECT COUNT(*) n FROM email_outbox WHERE status = 'failed' AND created_at >= ?", dayAgo),
    recentActions: db
      .prepare('SELECT admin_email, business_name, action, reason, created_at FROM admin_actions ORDER BY created_at DESC LIMIT 10')
      .all() as { admin_email: string; business_name: string; action: string; reason: string; created_at: string }[],
  };
}

const OWNER_MESSAGES: Record<AdminAction, (name: string, reason: string) => { title: string; body: string }> = {
  approve: (name) => ({
    title: `${name} is live on Tempo`,
    body: 'Your business was approved. Customers can now find it in Explore and book with you.',
  }),
  reject: (name, reason) => ({
    title: `${name} needs changes before it goes live`,
    body: `Your listing was not approved yet. Reason: ${reason} Update your business details and it goes back for review automatically.`,
  }),
  suspend: (name, reason) => ({
    title: `${name} has been taken offline`,
    body: `Your listing is hidden and cannot take new bookings. Reason: ${reason} Existing appointments are unchanged. Reply to this email to discuss.`,
  }),
  reinstate: (name) => ({
    title: `${name} is back online`,
    body: 'Your listing is visible again and can take bookings.',
  }),
};

export async function decideBusiness(db: DatabaseSync, admin: User, businessId: string, action: AdminAction, reason: string) {
  const rule = TRANSITIONS[action];
  const business = db.prepare('SELECT id, name, owner_id, status FROM businesses WHERE id = ?').get(businessId) as
    | { id: string; name: string; owner_id: string; status: BusinessStatus }
    | undefined;
  if (!business) throw new ApiError(404, 'That business could not be found.');
  if (!rule.from.includes(business.status)) {
    throw new ApiError(409, `This business is ${business.status}, so it cannot be ${PAST[action]}. Refresh the list.`);
  }
  const note = reason.trim();
  if (rule.needsReason && note.length < 5) throw new ApiError(400, 'Please give the owner a short reason.');

  const ts = nowIso();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE businesses SET status = ?, review_note = ?, reviewed_at = ? WHERE id = ?').run(
      rule.to,
      rule.needsReason ? note : '',
      ts,
      business.id,
    );
    db.prepare(
      'INSERT INTO admin_actions (id, admin_id, admin_email, business_id, business_name, action, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(uid(), admin.id, admin.email, business.id, business.name, action, note, ts);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const msg = OWNER_MESSAGES[action](business.name, note.endsWith('.') || !note ? note : `${note}.`);
  // In-app notice and email, following the owner's notification settings (the dashboard banner shows the status regardless).
  await notifyUser(db, {
    userId: business.owner_id,
    type: `business_${rule.to}`,
    title: msg.title,
    body: msg.body,
    actionUrl: '/owner/settings',
    businessId: business.id,
    email: { subject: msg.title, kind: `business_${action}`, kicker: 'Your Tempo listing', ctaLabel: 'Open your business settings' },
  }).catch((error) => console.error('[tempo] could not notify owner of admin decision', error instanceof Error ? error.name : 'error'));

  return { status: rule.to };
}

/** Tells every admin a business is waiting for review. Never blocks or fails the owner's request. */
export function notifyAdminsOfReview(db: DatabaseSync, businessName: string, why: 'new' | 'resubmitted'): void {
  for (const to of adminEmails()) {
    void deliverEmail(db, {
      userId: null,
      to,
      subject: why === 'new' ? `New business to review: ${businessName}` : `Business resubmitted for review: ${businessName}`,
      kind: 'admin_review',
      content: {
        kicker: 'Tempo admin',
        heading: why === 'new' ? 'A new business is waiting for approval' : 'A business updated its listing after a rejection',
        intro: `${businessName} is hidden from customers until you approve it.`,
        ctaLabel: 'Open the review queue',
        ctaUrl: '/admin',
      },
    }).catch(() => undefined);
  }
}

export const USERS_PAGE_SIZE = 50;

/** All accounts for the admin users list: search by name, email or phone; filter by role. Newest first, 50 per page. */
export function listUsersForAdmin(db: DatabaseSync, opts: { q?: string; role?: 'owner' | 'customer' | 'all'; page?: number }) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const q = (opts.q ?? '').trim().toLowerCase();
  if (q) {
    // LIKE wildcards in the search text are matched literally.
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(lower(u.name) LIKE ? ESCAPE '\\' OR lower(u.email) LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\' OR lower(b.name) LIKE ? ESCAPE '\\')");
    args.push(like, like, like, like);
  }
  if (opts.role === 'owner' || opts.role === 'customer') {
    where.push('u.role = ?');
    args.push(opts.role);
  }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, Math.floor(opts.page ?? 1));

  const total = (db.prepare(`SELECT COUNT(*) n FROM users u LEFT JOIN businesses b ON b.owner_id = u.id ${filter}`).get(...args) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.city, u.created_at,
         b.name AS business_name, b.slug AS business_slug, b.status AS business_status,
         (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_sign_in,
         (SELECT COUNT(*) FROM bookings bk WHERE bk.customer_id = u.id) AS bookings_made,
         (SELECT COUNT(*) FROM bookings bk WHERE bk.business_id = b.id) AS bookings_received
       FROM users u LEFT JOIN businesses b ON b.owner_id = u.id
       ${filter}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...args, USERS_PAGE_SIZE, (page - 1) * USERS_PAGE_SIZE) as {
    id: string; name: string; email: string; role: 'owner' | 'customer'; phone: string; city: string; created_at: string;
    business_name: string | null; business_slug: string | null; business_status: BusinessStatus | null;
    last_sign_in: string | null; bookings_made: number; bookings_received: number | null;
  }[];

  return {
    total,
    page,
    pageSize: USERS_PAGE_SIZE,
    users: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      phone: r.phone,
      city: r.city,
      createdAt: r.created_at,
      lastSignIn: r.last_sign_in,
      isAdmin: isAdminEmail(r.email),
      bookings: r.role === 'owner' ? (r.bookings_received ?? 0) : r.bookings_made,
      business: r.business_name ? { name: r.business_name, slug: r.business_slug!, status: r.business_status! } : null,
    })),
  };
}
