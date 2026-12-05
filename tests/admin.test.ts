import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { DateTime } from 'luxon';
import type { User } from '../shared/types.js';
import { createBooking } from '../server/booking-service.js';
import { adminDeleteUser, decideBusiness, listBusinessesForAdmin } from '../server/admin-service.js';
import { isAdminEmail } from '../server/auth.js';
import { initSchema } from '../server/schema.js';
import { isVisibleTo, listBusinessRows } from '../server/serializers.js';
import { getSlots } from '../server/slots.js';

const ZONE = 'Africa/Gaborone';
const DATE = DateTime.now().setZone(ZONE).plus({ days: 4 }).toISODate()!;
const now = () => new Date().toISOString();
const user = (id: string, role: 'owner' | 'customer', extra: Partial<User> = {}): User => ({
  id, name: id, email: `${id}@test.local`, role, emailNotifications: false, inAppNotifications: true,
  phone: '', address: '', city: 'Gaborone', ...extra,
});
const owner = user('owner-1', 'owner');
const customer = user('customer-1', 'customer');
const admin = user('admin-1', 'customer', { isAdmin: true });

function setup(status: string) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  for (const u of [owner, customer, admin]) {
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, email_notifications, in_app_notifications, created_at)
       VALUES (?, ?, ?, 'x', ?, 0, 1, ?)`,
    ).run(u.id, u.name, u.email, u.role, now());
  }
  db.prepare(
    `INSERT INTO businesses (id, owner_id, name, slug, category, timezone, approval_required, created_at, status)
     VALUES ('biz-1', 'owner-1', 'Test Studio', 'test-studio', 'Barbering', ?, 0, ?, ?)`,
  ).run(ZONE, now(), status);
  db.prepare(
    `INSERT INTO services (id, business_id, name, description, duration_minutes, buffer_minutes, price_cents, is_active, sort_order, created_at)
     VALUES ('svc-1', 'biz-1', 'Cut', '', 30, 0, 5000, 1, 1, ?)`,
  ).run(now());
  db.prepare(`INSERT INTO availability_rules (id, business_id, weekday, start_minute, end_minute, is_active) VALUES ('r1', 'biz-1', ?, 540, 720, 1)`)
    .run(DateTime.fromISO(DATE, { zone: ZONE }).weekday % 7);
  const slot = getSlots(db, {
    business: { id: 'biz-1', name: 'Test Studio', slug: 'test-studio', timezone: ZONE },
    service: { id: 'svc-1', name: 'Cut', duration_minutes: 30, buffer_minutes: 0, price_cents: 5000, is_active: 1 },
    date: DATE,
  }).slots[0];
  return { db, book: () => createBooking(db, customer, { serviceId: 'svc-1', startsAt: slot.startsAt }) };
}
const status = (db: DatabaseSync) => (db.prepare("SELECT status FROM businesses WHERE id = 'biz-1'").get() as { status: string }).status;

test('a pending business is hidden from customers and cannot be booked', async () => {
  const { db, book } = setup('pending');
  assert.equal(listBusinessRows(db).length, 0);
  assert.equal(isVisibleTo({ status: 'pending', owner_id: 'owner-1' }, customer), false);
  assert.equal(isVisibleTo({ status: 'pending', owner_id: 'owner-1' }, owner), true, 'the owner can still preview it');
  assert.equal(isVisibleTo({ status: 'pending', owner_id: 'owner-1' }, admin), true, 'admins can review it');
  await assert.rejects(book(), /not taking bookings/);
});

test('approving makes it listed and bookable, and is recorded', async () => {
  const { db, book } = setup('pending');
  await decideBusiness(db, admin, 'biz-1', 'approve', '');
  assert.equal(status(db), 'approved');
  assert.equal(listBusinessRows(db).length, 1);
  await book();
  const audit = db.prepare('SELECT admin_email, action FROM admin_actions').all() as { admin_email: string; action: string }[];
  assert.deepEqual(audit.map((a) => [a.admin_email, a.action]), [['admin-1@test.local', 'approve']]);
  assert.equal(
    (db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = 'owner-1' AND type = 'business_approved'").get() as { n: number }).n,
    1,
    'the owner was told',
  );
});

test('reject and suspend need a reason; suspending stops new bookings', async () => {
  const { db, book } = setup('approved');
  await assert.rejects(decideBusiness(db, admin, 'biz-1', 'suspend', ''), /reason/);
  await decideBusiness(db, admin, 'biz-1', 'suspend', 'Reports of fake listings');
  assert.equal(status(db), 'suspended');
  await assert.rejects(book(), /not taking bookings/);
  assert.equal(listBusinessesForAdmin(db, 'suspended')[0].reviewNote, 'Reports of fake listings');
  await decideBusiness(db, admin, 'biz-1', 'reinstate', '');
  assert.equal(status(db), 'approved');
});

test('impossible transitions are refused', async () => {
  const { db } = setup('approved');
  await assert.rejects(decideBusiness(db, admin, 'biz-1', 'reject', 'Too late for this'), /cannot be rejected/);
  await assert.rejects(decideBusiness(db, admin, 'biz-1', 'reinstate', ''), /cannot be reinstated/);
});

test('the review queue flags listings still on sign-up defaults', () => {
  const { db } = setup('pending');
  assert.deepEqual(listBusinessesForAdmin(db, 'pending')[0].missing, ['address', 'city', 'phone', 'description']);
});

test('admin rights come only from ADMIN_EMAILS', () => {
  const before = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = ' Boss@Example.com , second@example.com';
  assert.equal(isAdminEmail('boss@example.com'), true);
  assert.equal(isAdminEmail('someone@example.com'), false);
  process.env.ADMIN_EMAILS = '';
  assert.equal(isAdminEmail('boss@example.com'), false);
  process.env.ADMIN_EMAILS = before;
});

test('the users list searches, filters by role and shows each account in context', async () => {
  const { db, book } = setup('approved');
  await book();
  const { listUsersForAdmin } = await import('../server/admin-service.js');
  const all = listUsersForAdmin(db, {});
  assert.equal(all.total, 3);
  const ownerRow = all.users.find((u) => u.id === 'owner-1')!;
  assert.deepEqual(ownerRow.business, { name: 'Test Studio', slug: 'test-studio', status: 'approved' });
  assert.equal(ownerRow.bookings, 1, 'an owner counts bookings received');
  assert.equal(all.users.find((u) => u.id === 'customer-1')!.bookings, 1, 'a customer counts bookings made');
  assert.deepEqual(listUsersForAdmin(db, { role: 'owner' }).users.map((u) => u.id), ['owner-1']);
  assert.deepEqual(listUsersForAdmin(db, { q: 'TEST STUDIO' }).users.map((u) => u.id), ['owner-1'], 'finds owners by business name');
  assert.equal(listUsersForAdmin(db, { q: '%' }).total, 0, 'a % in the search is not a wildcard');
});

test('an admin can delete an account: guarded, erased, logged by name only, and the other side is told', async () => {
  const { db, book } = setup('approved');
  await book();
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const del = (id: string, reason: string, confirmEmail: string) => adminDeleteUser(db, admin, id, { reason, confirmEmail });

  await assert.rejects(del('admin-1', 'Testing self', 'admin-1@test.local'), /your own account/);
  await assert.rejects(del('customer-1', 'Fake bookings', 'someone@else.test'), /does not match/);
  await assert.rejects(del('customer-1', 'no', 'customer-1@test.local'), /reason/);
  process.env.ADMIN_EMAILS = 'customer-1@test.local';
  try {
    await assert.rejects(del('customer-1', 'Fake bookings', 'customer-1@test.local'), /admin account/);
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
  assert.equal(n("SELECT COUNT(*) n FROM users WHERE id = 'customer-1'"), 1, 'refused attempts change nothing');

  const result = await del('customer-1', 'Repeated fake bookings', 'CUSTOMER-1@test.local');
  assert.equal(result.cancelledBookings, 1);
  assert.equal(n("SELECT COUNT(*) n FROM users WHERE id = 'customer-1'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM notifications WHERE user_id = 'owner-1' AND type = 'booking_cancelled'"), 1, 'the business was told');
  const log = db.prepare("SELECT business_name, reason FROM admin_actions WHERE action = 'delete_account'").all() as { business_name: string; reason: string }[];
  assert.deepEqual(log.map((l) => ({ ...l })), [{ business_name: 'customer-1', reason: 'Repeated fake bookings' }]);
  assert.equal(n("SELECT COUNT(*) n FROM email_outbox WHERE to_email = 'customer-1@test.local'"), 0, 'no copy of their email address is kept');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);

  await del('owner-1', 'Business closed down', 'owner-1@test.local');
  assert.equal(n('SELECT COUNT(*) n FROM businesses'), 0);
  assert.equal((db.prepare("SELECT business_name FROM admin_actions WHERE action = 'delete_account' ORDER BY rowid DESC").get() as { business_name: string }).business_name, 'owner-1 (Test Studio)');
});
