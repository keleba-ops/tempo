// Removes the seeded sample data (every account on the @tempo.demo domain, their businesses,
// services, bookings, messages, etc.). Real accounts are never touched.
//
//   npm run purge-demo            -> dry run: shows what would be removed
//   npm run purge-demo -- --apply -> takes a backup first, then deletes in one transaction
import path from 'node:path';
import { db, dbPath } from './db.js';
import { createBackup } from './backup.js';

const apply = process.argv.includes('--apply');
const DEMO = `%@tempo.demo`;

const count = (sql: string) => (db.prepare(sql).get(DEMO) as { n: number }).n;
const demoUsers = `SELECT id FROM users WHERE email LIKE ?`;
const demoBusinesses = `SELECT id FROM businesses WHERE owner_id IN (${demoUsers})`;

const report = {
  demoAccounts: count(`SELECT COUNT(*) n FROM users WHERE email LIKE ?`),
  demoBusinesses: count(`SELECT COUNT(*) n FROM businesses WHERE owner_id IN (${demoUsers})`),
  bookingsAtDemoBusinesses: count(`SELECT COUNT(*) n FROM bookings WHERE business_id IN (${demoBusinesses})`),
  // Real people who booked or messaged a fake business. Those records go too: the business never existed.
  realCustomersAffected: count(
    `SELECT COUNT(DISTINCT customer_id) n FROM bookings
       WHERE business_id IN (${demoBusinesses})
         AND customer_id NOT IN (SELECT id FROM users WHERE email LIKE '%@tempo.demo')`,
  ),
  realAccountsKept: (db.prepare(`SELECT COUNT(*) n FROM users WHERE email NOT LIKE ?`).get(DEMO) as { n: number }).n,
};

console.log(`Database: ${dbPath}`);
console.table(report);

if (!apply) {
  console.log('Dry run only. Re-run with --apply to delete.');
  process.exit(0);
}

const backup = createBackup(db, { dir: path.join(path.dirname(dbPath), 'backups'), keep: 30 });
console.log(`Backup taken first: ${backup}`);

db.exec('BEGIN');
try {
  // bookings.service_id is ON DELETE RESTRICT, so clear bookings before the cascade removes services.
  db.prepare(`DELETE FROM bookings WHERE business_id IN (${demoBusinesses}) OR customer_id IN (${demoUsers})`).run(DEMO, DEMO);
  db.prepare(`DELETE FROM email_outbox WHERE to_email LIKE ?`).run(DEMO);
  const { changes } = db.prepare(`DELETE FROM users WHERE email LIKE ?`).run(DEMO);
  db.exec('COMMIT');
  console.log(`Removed ${changes} demo accounts and everything attached to them.`);
} catch (error) {
  db.exec('ROLLBACK');
  console.error('Purge failed, nothing was changed.', error);
  process.exit(1);
}
