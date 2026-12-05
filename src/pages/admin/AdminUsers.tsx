import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import type { BusinessStatus } from '../../../shared/types';
import { get, post } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../lib/format';
import { PageLoader } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Loading';

const ZONE = 'Africa/Gaborone';
type RoleFilter = 'all' | 'customer' | 'owner';

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'customer';
  phone: string;
  city: string;
  createdAt: string;
  lastSignIn: string | null;
  isAdmin: boolean;
  bookings: number;
  business: { name: string; slug: string; status: BusinessStatus } | null;
}

const BUSINESS_STATUS: Record<BusinessStatus, string> = {
  pending: 'Waiting for review',
  approved: 'Live',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

export function AdminUsers() {
  const { toast } = useToast();
  const { user: me } = useAuth();
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [role, setRole] = useState<RoleFilter>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; pageSize: number; users: AdminUser[] } | null>(null);

  // Search after a short pause in typing rather than on every key.
  useEffect(() => {
    const t = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    const params = new URLSearchParams({ role, page: String(page) });
    if (search) params.set('q', search);
    get<{ total: number; pageSize: number; users: AdminUser[] }>(`/admin/users?${params}`)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((error) => toast(error instanceof Error ? error.message : 'Could not load accounts.', 'error'));
    return () => { cancelled = true; };
  }, [role, search, page, toast, reload]);

  function closeDelete() {
    if (busy) return;
    setDeleting(null); setReason(''); setConfirmEmail(''); setDeleteError('');
  }

  async function runDelete() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError('');
    try {
      const r = await post<{ cancelledBookings: number; emailed: boolean }>(`/admin/users/${deleting.id}/delete`, { reason, confirmEmail });
      toast(
        `${deleting.name}'s account was deleted.` +
          (r.cancelledBookings > 0 ? ` ${r.cancelledBookings} upcoming booking${r.cancelledBookings === 1 ? ' was' : 's were'} cancelled with notice.` : '') +
          (r.emailed ? ' They have been emailed.' : ' The email to them could not be sent.'),
      );
      setBusy(false);
      setDeleting(null); setReason(''); setConfirmEmail('');
      setReload((n) => n + 1);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the account.');
      setBusy(false);
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="admin-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Tempo admin</div>
          <h1>Users</h1>
          <p>Every account on Tempo, newest first.{data ? ` ${data.total} ${data.total === 1 ? 'account' : 'accounts'}${search || role !== 'all' ? (data.total === 1 ? ' matches' : ' match') : ''}.` : ''}</p>
        </div>
      </div>

      <div className="bookings-toolbar admin-users-toolbar">
        <div className="segmented-tabs" role="tablist">
          {(['all', 'customer', 'owner'] as RoleFilter[]).map((r) => (
            <button key={r} className={role === r ? 'active' : ''} role="tab" aria-selected={role === r} onClick={() => { setRole(r); setPage(1); }}>
              {r === 'all' ? 'Everyone' : r === 'customer' ? 'Customers' : 'Business owners'}
            </button>
          ))}
        </div>
        <div className="search-input-sm">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email, phone or business" aria-label="Search accounts" />
          {query && <button onClick={() => setQuery('')} aria-label="Clear search"><X size={14} /></button>}
        </div>
      </div>

      {!data ? (
        <PageLoader />
      ) : data.users.length === 0 ? (
        <EmptyState icon={<Users size={22} />} title="No accounts found" description={search ? 'Try a different name, email or phone number.' : 'Nobody has signed up yet.'} />
      ) : (
        <div className="panel admin-users">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Type</th>
                <th>Contact</th>
                <th>Bookings</th>
                <th>Joined</th>
                <th>Last sign-in</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    {u.isAdmin && <span className="admin-tag"><ShieldCheck size={11} /> Admin</span>}
                    <span className="admin-sub"><a href={`mailto:${u.email}`}>{u.email}</a></span>
                  </td>
                  <td>
                    {u.role === 'owner' ? 'Business owner' : 'Customer'}
                    {u.business && (
                      <span className="admin-sub">
                        <Link to={`/b/${u.business.slug}`}>{u.business.name}</Link>
                        {' · '}<span className={`admin-status-text admin-status-text-${u.business.status}`}>{BUSINESS_STATUS[u.business.status]}</span>
                      </span>
                    )}
                  </td>
                  <td>{u.phone || '—'}<span className="admin-sub">{u.city || '—'}</span></td>
                  <td>{u.bookings}<span className="admin-sub">{u.role === 'owner' ? 'received' : 'made'}</span></td>
                  <td>{formatDate(u.createdAt, ZONE, 'short')}</td>
                  <td>{u.lastSignIn ? formatDate(u.lastSignIn, ZONE, 'short') : 'Never'}</td>
                  <td className="admin-row-actions">
                    {!u.isAdmin && u.id !== me?.id && (
                      <button className="icon-btn icon-btn-danger" onClick={() => setDeleting(u)} aria-label={`Delete ${u.name}'s account`} title="Delete account">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!deleting} onClose={closeDelete} title="Delete this account?" eyebrow="This cannot be undone" size="sm">
        {deleting && (
          <div className="delete-modal">
            <p className="admin-delete-who"><strong>{deleting.name}</strong> · {deleting.email}</p>
            <ul>
              {deleting.business ? (
                <>
                  <li><strong>{deleting.business.name}</strong> disappears from Tempo straight away, with its services and history.</li>
                  <li>Every upcoming appointment is cancelled and each customer is emailed.</li>
                </>
              ) : (
                <li>Their upcoming appointments are cancelled and each business is told the slot is free.</li>
              )}
              <li>Their profile, bookings, favourites and messages are deleted.</li>
              <li>They are emailed that their account was closed, with your reason.</li>
              <li>The decision log keeps their name and your reason, not their email.</li>
            </ul>
            <label className="field-label">Reason (sent to them)
              <textarea className="input" rows={3} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Repeated fake bookings after two warnings" />
            </label>
            <label className="field-label">Type their email to confirm
              <input className="input" autoComplete="off" spellCheck={false} value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} placeholder={deleting.email} />
            </label>
            {deleteError && <p className="gate-error" role="alert">{deleteError}</p>}
            <div className="delete-modal-actions">
              <button type="button" className="btn btn-outline" onClick={closeDelete} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={() => void runDelete()}
                disabled={busy || reason.trim().length < 5 || confirmEmail.trim().toLowerCase() !== deleting.email.toLowerCase()}>
                {busy ? <Spinner /> : 'Delete permanently'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {data && pages > 1 && (
        <div className="admin-pager">
          <button className="btn btn-sm btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="btn btn-sm btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
