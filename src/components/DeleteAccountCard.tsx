import { useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from './Modal';
import { Spinner } from './Loading';

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6);
// The card can sit inside the owner settings <form>: stop Enter from submitting that form.
const noSubmit = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };

/** Permanent account deletion (right to erasure). Not a <form>: it sits inside the owner settings form. */
export function DeleteAccountCard() {
  const { user, deleteAccount } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwner = user?.role === 'owner';

  function close() {
    if (busy) return;
    setOpen(false); setPin(''); setConfirm(''); setError('');
  }

  async function run() {
    setError('');
    setBusy(true);
    try {
      const { cancelledBookings } = await deleteAccount(pin);
      navigate('/', { replace: true });
      toast(
        cancelledBookings > 0
          ? `Your account has been deleted. ${cancelledBookings} upcoming booking${cancelledBookings === 1 ? ' was' : 's were'} cancelled and the other side was told.`
          : 'Your account has been deleted.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete your account.');
      setBusy(false);
    }
  }

  return (
    <div className="settings-note delete-card">
      <h3><Trash2 size={15} /> Delete your account</h3>
      <p>
        {isOwner
          ? 'Removes you, your business listing, services and booking history from Tempo for good.'
          : 'Removes your profile, bookings, favourites and messages from Tempo for good.'}
      </p>
      <button type="button" className="btn btn-sm btn-danger-outline btn-block" onClick={() => setOpen(true)}>
        Delete my account…
      </button>

      <Modal open={open} onClose={close} title="Delete your account?" eyebrow="This cannot be undone" size="sm">
        <div className="delete-modal">
          <ul>
            {isOwner ? (
              <>
                <li>Your business disappears from Tempo straight away.</li>
                <li>Every upcoming appointment is cancelled and each customer gets an email saying so.</li>
                <li>Your services, opening hours, booking history and messages are deleted.</li>
              </>
            ) : (
              <>
                <li>Your upcoming appointments are cancelled and each business is told the slot is free.</li>
                <li>Your profile, booking history, favourites and messages are deleted.</li>
              </>
            )}
            <li>Backup copies are cleared automatically within 14 days (<Link to="/privacy" onClick={close}>privacy notice</Link>).</li>
          </ul>
          <label className="field-label">Your 6-digit PIN
            <input className="input pin-input" type="password" inputMode="numeric" maxLength={6} autoComplete="current-password"
              value={pin} onKeyDown={noSubmit} onChange={(e) => setPin(digits(e.target.value))} />
          </label>
          <label className="field-label">Type DELETE to confirm
            <input className="input" autoCapitalize="characters" autoComplete="off" value={confirm}
              onKeyDown={noSubmit} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          {error && <p className="gate-error" role="alert">{error}</p>}
          <div className="delete-modal-actions">
            <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>Keep my account</button>
            <button type="button" className="btn btn-danger" disabled={busy || pin.length < 6 || confirm.trim() !== 'DELETE'} onClick={() => void run()}>
              {busy ? <Spinner /> : 'Delete permanently'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
