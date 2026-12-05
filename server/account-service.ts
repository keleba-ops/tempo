import type { DatabaseSync } from 'node:sqlite';
import type { User } from '../shared/types.js';
import { cancelBooking } from './booking-service.js';
import { nowIso } from './utils.js';

export interface DeletionSummary {
  cancelledBookings: number;
}

/**
 * Permanently deletes a user and everything attached to them (right to erasure, DPA 2024 s.44).
 *
 * Before deleting, every upcoming booking is cancelled through the normal flow so the other side is told:
 *  - a customer's businesses get the usual "customer cancelled" notice;
 *  - an owner's customers get the usual "business cancelled" email, so nobody turns up to a closed business.
 * The rows then go in one transaction. Daily backups age out after 14 days, as the privacy notice says.
 */
export async function deleteAccount(db: DatabaseSync, user: User): Promise<DeletionSummary> {
  const isOwner = user.role === 'owner';
  const upcoming = db
    .prepare(
      isOwner
        ? `SELECT b.id FROM bookings b JOIN businesses biz ON biz.id = b.business_id
             WHERE biz.owner_id = ? AND b.status IN ('pending', 'confirmed') AND b.starts_at > ?`
        : `SELECT id FROM bookings WHERE customer_id = ? AND status IN ('pending', 'confirmed') AND starts_at > ?`,
    )
    .all(user.id, nowIso()) as { id: string }[];

  const reason = isOwner ? 'This business has closed its Tempo account.' : 'The customer closed their Tempo account.';
  let cancelled = 0;
  for (const { id } of upcoming) {
    // A failed notification must not leave the account half-deleted: the booking goes with the account anyway.
    try {
      await cancelBooking(db, user, id, reason, isOwner, { skipPolicy: true, skipSlotAlerts: isOwner });
      cancelled += 1;
    } catch (error) {
      console.error('[tempo] Could not cancel booking during account deletion', id, error);
    }
  }

  db.exec('BEGIN');
  try {
    // bookings.service_id is ON DELETE RESTRICT, so remove an owner's bookings before the
    // cascade from users -> businesses -> services reaches them.
    db.prepare(
      `DELETE FROM bookings WHERE customer_id = ? OR business_id IN (SELECT id FROM businesses WHERE owner_id = ?)`,
    ).run(user.id, user.id);
    db.prepare('DELETE FROM email_outbox WHERE user_id = ? OR to_email = ? COLLATE NOCASE').run(user.id, user.email);
    db.prepare('DELETE FROM email_codes WHERE email = ? COLLATE NOCASE').run(user.email);
    // Cascades: sessions, businesses (+ services, availability, conversations), favorites, watchlist,
    // messages they sent, notifications.
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { cancelledBookings: cancelled };
}
