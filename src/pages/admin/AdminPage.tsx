import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarDays, Check, Mail, PauseCircle, PlayCircle, Store, Users, X } from 'lucide-react';
import type { BusinessStatus } from '../../../shared/types';
import { get, post } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../lib/format';
import { PageLoader, Spinner } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';

const ZONE = 'Africa/Gaborone';

type Action = 'approve' | 'reject' | 'suspend' | 'reinstate';
type Tab = BusinessStatus | 'all';

interface Overview {
  businesses: Record<BusinessStatus, number>;
  owners: number;
  customers: number;
  newAccountsThisWeek: number;
  bookingsThisWeek: number;
  upcomingBookings: number;
  failedEmails24h: number;
  recentActions: { admin_email: string; business_name: string; action: string; reason: string; created_at: string }[];
}

interface AdminBusiness {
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
  reviewNote: string;
  reviewedAt: string | null;
  createdAt: string;
  owner: { id: string; name: string; email: string };
  serviceCount: number;
  upcomingBookings: number;
  totalBookings: number;
  missing: string[];
}

const TABS: { key: Tab; label: string }[] = [
  { key: 'pending', label: 'Waiting for review' },
  { key: 'approved', label: 'Live' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'all', label: 'All' },
];

const STATUS_LABEL: Record<BusinessStatus, string> = {
  pending: 'Waiting for review',
  approved: 'Live',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

const ACTION_COPY: Record<Action, { title: string; button: string; needsReason: boolean; hint: string }> = {
  approve: { title: 'Approve this business?', button: 'Approve and publish', needsReason: false, hint: 'It appears in Explore straight away and can take bookings. The owner gets an email.' },
  reject: { title: 'Ask for changes', button: 'Send back to owner', needsReason: true, hint: 'The owner sees this reason. When they update their listing it comes back to this queue.' },
  suspend: { title: 'Take this business offline?', button: 'Suspend', needsReason: true, hint: 'Hidden at once and no new bookings. Existing appointments stay as they are. The owner sees this reason.' },
  reinstate: { title: 'Bring this business back online?', button: 'Reinstate', needsReason: false, hint: 'It becomes visible and bookable again. The owner gets an email.' },
};

const ACTION_PAST: Record<string, string> = { approve: 'approved', reject: 'rejected', suspend: 'suspended', reinstate: 'reinstated', delete_account: 'account deleted' };

export function AdminPage() {
  const { toast } = useToast();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>('pending');
  const [items, setItems] = useState<AdminBusiness[] | null>(null);
  const [pending, setPending] = useState<{ business: AdminBusiness; action: Action } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(nextTab = tab) {
    try {
      const [o, list] = await Promise.all([
        get<Overview>('/admin/overview'),
        get<{ businesses: AdminBusiness[] }>(`/admin/businesses?status=${nextTab}`),
      ]);
      setOverview(o);
      setItems(list.businesses);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not load the admin area.', 'error');
    }
  }

  useEffect(() => {
    setItems(null);
    void load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  function open(business: AdminBusiness, action: Action) {
    setReason('');
    setPending({ business, action });
  }

  async function decide() {
    if (!pending) return;
    setBusy(true);
    try {
      await post(`/admin/businesses/${pending.business.id}/decision`, { action: pending.action, reason });
      toast(`${pending.business.name} ${ACTION_PAST[pending.action]}. The owner has been told.`);
      setPending(null);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That did not work.', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!overview) return <PageLoader label="Opening the admin area" />;
  const copy = pending ? ACTION_COPY[pending.action] : null;

  return (
    <div className="admin-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Tempo admin</div>
          <h1>Businesses</h1>
          <p>New businesses stay hidden from customers until you approve them here.</p>
        </div>
      </div>

      <div className="stat-row">
        <div className="stat-card">
          <span className="stat-icon stat-icon-gold"><Store size={17} /></span>
          <div><strong>{overview.businesses.pending}</strong><span>waiting for review</span></div>
          <span className="stat-trend">{overview.businesses.approved} live</span>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-icon-sage"><Users size={17} /></span>
          <div><strong>{overview.customers + overview.owners}</strong><span>accounts</span></div>
          <span className="stat-trend">{overview.customers} customers · {overview.owners} owners · {overview.newAccountsThisWeek} new this week</span>
        </div>
        <div className="stat-card">
          <span className="stat-icon"><CalendarDays size={17} /></span>
          <div><strong>{overview.bookingsThisWeek}</strong><span>bookings this week</span></div>
          <span className="stat-trend">{overview.upcomingBookings} upcoming</span>
        </div>
        <div className="stat-card">
          <span className={`stat-icon ${overview.failedEmails24h ? 'stat-icon-rose' : 'stat-icon-sage'}`}><Mail size={17} /></span>
          <div><strong>{overview.failedEmails24h}</strong><span>failed emails (24h)</span></div>
        </div>
      </div>

      <div className="segmented-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)} role="tab" aria-selected={tab === t.key}>
            {t.label}
            {t.key !== 'all' && overview.businesses[t.key] > 0 && <span className="tab-count">{overview.businesses[t.key]}</span>}
          </button>
        ))}
      </div>

      {!items ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Store size={22} />}
          title={tab === 'pending' ? 'Nothing waiting for review' : 'No businesses here'}
          description={tab === 'pending' ? 'When an owner signs up you get an email and they appear here.' : 'Try another tab.'}
        />
      ) : (
        <div className="admin-list">
          {items.map((b) => (
            <article key={b.id} className="panel admin-biz">
              <div className="admin-biz-head">
                <div>
                  <h3>{b.name}</h3>
                  <p className="panel-sub">
                    {b.category}{b.city ? ` · ${b.city}` : ''} · signed up {formatDate(b.createdAt, ZONE, 'short')}
                  </p>
                </div>
                <span className={`admin-status admin-status-${b.status}`}>{STATUS_LABEL[b.status]}</span>
              </div>

              <dl className="admin-facts">
                <div><dt>Owner</dt><dd>{b.owner.name} · <a href={`mailto:${b.owner.email}`}>{b.owner.email}</a></dd></div>
                <div><dt>Phone</dt><dd>{b.phone || '—'}</dd></div>
                <div><dt>Address</dt><dd>{[b.address, b.city].filter(Boolean).join(', ') || '—'}</dd></div>
                <div><dt>Services</dt><dd>{b.serviceCount}</dd></div>
                <div><dt>Bookings</dt><dd>{b.totalBookings} total · {b.upcomingBookings} upcoming</dd></div>
              </dl>
              {b.description && <p className="admin-desc">{b.description}</p>}

              {b.status === 'pending' && b.missing.length > 0 && (
                <p className="admin-missing">
                  <AlertTriangle size={14} /> Not filled in yet: {b.missing.join(', ')}. Consider asking for changes.
                </p>
              )}
              {b.reviewNote && (b.status === 'rejected' || b.status === 'suspended') && (
                <p className="admin-note">Reason given: {b.reviewNote}</p>
              )}

              <div className="admin-actions">
                <Link to={`/b/${b.slug}`} className="btn btn-sm btn-ghost">Preview listing</Link>
                {(b.status === 'pending' || b.status === 'rejected') && (
                  <button className="btn btn-sm btn-accent" onClick={() => open(b, 'approve')}><Check size={14} /> Approve</button>
                )}
                {b.status === 'pending' && (
                  <button className="btn btn-sm btn-outline" onClick={() => open(b, 'reject')}><X size={14} /> Ask for changes</button>
                )}
                {b.status === 'approved' && (
                  <button className="btn btn-sm btn-danger-outline" onClick={() => open(b, 'suspend')}><PauseCircle size={14} /> Suspend</button>
                )}
                {b.status === 'suspended' && (
                  <button className="btn btn-sm btn-accent" onClick={() => open(b, 'reinstate')}><PlayCircle size={14} /> Reinstate</button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {overview.recentActions.length > 0 && (
        <section className="panel admin-log">
          <div className="panel-head"><h3>Recent decisions</h3></div>
          <ul>
            {overview.recentActions.map((a, i) => (
              <li key={i}>
                <strong>{a.business_name}</strong> {ACTION_PAST[a.action] ?? a.action} by {a.admin_email}
                <span> · {formatDate(a.created_at, ZONE, 'short')}</span>
                {a.reason && <em> — {a.reason}</em>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={!!pending} onClose={() => !busy && setPending(null)} title={copy?.title ?? ''} eyebrow={pending?.business.name} size="sm">
        {pending && copy && (
          <div className="delete-modal">
            <p>{copy.hint}</p>
            {copy.needsReason && (
              <label className="field">
                <span className="field-label">Reason for the owner</span>
                <textarea className="textarea" rows={3} value={reason} maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={pending.action === 'reject' ? 'e.g. Please add your street address and at least one service with a price.' : 'e.g. Several customers reported bookings that were not honoured.'} />
              </label>
            )}
            <div className="delete-modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setPending(null)} disabled={busy}>Cancel</button>
              <button type="button" className={pending.action === 'suspend' ? 'btn btn-danger' : 'btn btn-accent'}
                disabled={busy || (copy.needsReason && reason.trim().length < 5)} onClick={() => void decide()}>
                {busy ? <Spinner /> : copy.button}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
