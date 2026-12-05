import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { DateTime } from 'luxon';
import type { User } from '../shared/types.js';
import { createBooking } from '../server/booking-service.js';
import { deleteAccount } from '../server/account-service.js';
import { initSchema } from '../server/schema.js';
import { getSlots } from '../server/slots.js';

const ZONE = 'Africa/Gaborone';
const DATE = DateTime.now().setZone(ZONE).plus({ days: 4 }).toISODate()!;
const now = () => new Date().toISOString();

function makeUser(id: string, role: 'owner' | 'customer'): User {
  return {
    id, name: id, email: `${id}@test.local`, role,
    emailNotifications: false, inAppNotifications: true,
    phone: '+267 74 000 000', address: 'Plot 1', city: 'Gaborone',
  };
}
const owner = makeUser('owner-1', 'owner');
const customer = makeUser('customer-1', 'customer');

async function setupWithBooking() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  for (const u of [owner, customer]) {
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, email_notifications, in_app_notifications, created_at)
       VALUES (?, ?, ?, 'x', ?, 0, 1, ?)`,
    ).run(u.id, u.name, u.email, u.role, now());
  }
  db.prepare(
    `INSERT INTO businesses (id, owner_id, name, slug, category, timezone, approval_required, created_at)
     VALUES ('biz-1', 'owner-1', 'Test Studio', 'test-studio', 'Barbering', ?, 0, ?)`,
  ).run(ZONE, now());
  db.prepare(
    `INSERT INTO services (id, business_id, name, description, duration_minutes, buffer_minutes, price_cents, is_active, sort_order, created_at)
     VALUES ('svc-1', 'biz-1', 'Cut', '', 30, 0, 5000, 1, 1, ?)`,
  ).run(now());
  db.prepare(
    `INSERT INTO availability_rules (id, business_id, weekday, start_minute, end_minute, is_active) VALUES ('r1', 'biz-1', ?, 540, 720, 1)`,
  ).run(DateTime.fromISO(DATE, { zone: ZONE }).weekday % 7);
  db.prepare(`INSERT INTO email_codes (id, email, purpose, code_hash, expires_at, created_at) VALUES ('c1', ?, 'recover', 'h', ?, ?)`)
    .run(customer.email, now(), now());

  const business = { id: 'biz-1', name: 'Test Studio', slug: 'test-studio', timezone: ZONE };
  const service = { id: 'svc-1', name: 'Cut', duration_minutes: 30, buffer_minutes: 0, price_cents: 5000, is_active: 1 };
  const slot = getSlots(db, { business, service, date: DATE }).slots[0];
  const booking = await createBooking(db, customer, { serviceId: 'svc-1', startsAt: slot.startsAt });
  return { db, booking };
}

const count = (db: DatabaseSync, sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { n: number }).n;

test('deleting a customer cancels their upcoming bookings, tells the business, and erases them', async () => {
  const { db } = await setupWithBooking();
  const result = await deleteAccount(db, customer);

  assert.equal(result.cancelledBookings, 1);
  assert.equal(count(db, `SELECT COUNT(*) n FROM users WHERE id = 'customer-1'`), 0);
  assert.equal(count(db, `SELECT COUNT(*) n FROM bookings`), 0);
  assert.equal(count(db, `SELECT COUNT(*) n FROM email_codes WHERE email = ?`, customer.email), 0);
  assert.equal(count(db, `SELECT COUNT(*) n FROM businesses`), 1, 'the business is untouched');
  assert.equal(
    count(db, `SELECT COUNT(*) n FROM notifications WHERE user_id = 'owner-1' AND type = 'booking_cancelled'`),
    1,
    'the owner was told the slot is free',
  );
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('deleting an owner cancels customers’ upcoming bookings with notice and removes the business', async () => {
  const { db } = await setupWithBooking();
  const result = await deleteAccount(db, owner);

  assert.equal(result.cancelledBookings, 1);
  assert.equal(count(db, `SELECT COUNT(*) n FROM businesses`), 0);
  assert.equal(count(db, `SELECT COUNT(*) n FROM services`), 0);
  assert.equal(count(db, `SELECT COUNT(*) n FROM users WHERE id = 'customer-1'`), 1, 'the customer keeps their account');
  assert.equal(
    count(db, `SELECT COUNT(*) n FROM notifications WHERE user_id = 'customer-1' AND type = 'booking_cancelled'`),
    1,
    'the customer was told the appointment is off',
  );
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});
