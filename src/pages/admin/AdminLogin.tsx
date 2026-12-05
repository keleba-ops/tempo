import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../../lib/api';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { Spinner } from '../../components/Loading';
import { useAuth } from '../../context/AuthContext';

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6);

/**
 * Admin sign-in, two steps: email + PIN, then a 6-digit code emailed to the admin's inbox. Only that second step
 * gives a session admin rights (for 12 hours). No sign-up: admin accounts come only from the server's ADMIN_EMAILS
 * list; an admin's first visit uses "Forgot your PIN?" to verify the inbox and set a PIN, then signs in normally.
 * The server refuses non-admin accounts here with the same message as a wrong PIN.
 */
export function AdminLogin() {
  const { user, loading, verifyAdmin, startRecover, verifyRecover, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = params.get('returnTo')?.startsWith('/admin') ? params.get('returnTo')! : '/admin';
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  if (loading) return null;
  if (user?.isAdmin) return <Navigate to={returnTo} replace />;

  function switchMode(next: 'login' | 'recover') {
    setMode(next); setStep('email'); setPin(''); setPin2(''); setCode(''); setError(''); setNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login' && step === 'email') {
        await post('/auth/login', { email, pin, adminOnly: true });
        setPin('');
        setStep('code');
        setCooldown(60);
      } else if (mode === 'login') {
        await verifyAdmin({ email, code });
        navigate(returnTo, { replace: true });
      } else if (step === 'email') {
        await startRecover(email);
        setStep('code');
        setCooldown(60);
      } else {
        if (pin !== pin2) throw new Error('The two PINs do not match.');
        await verifyRecover({ email, code, pin });
        // A new PIN is not an admin sign-in: sign out of the ordinary session it opened and do the two steps.
        await logout();
        switchMode('login');
        setNotice('Your PIN is saved. Sign in with it now; we will email you a code to finish.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // A signed-in customer or owner sees the same thing as anyone else: just the admin sign-in.
  const title = mode === 'login' ? (step === 'email' ? 'Admin sign-in' : 'Check your email') : step === 'email' ? 'Set or reset your PIN' : 'Check your email';
  const sub =
    mode === 'login'
      ? step === 'email' ? 'For Tempo administrators only.' : `We sent a 6-digit sign-in code to ${email}. It expires in 10 minutes.`
      : step === 'email'
        ? 'Enter your admin email. We will send you a 6-digit code.'
        : `If ${email} is an admin address, a code is on its way. It expires in 10 minutes.`;

  return (
    <div className="admin-login">
      <form className="gate admin-login-card" onSubmit={submit}>
        <Logo to="/" />
        <span className="admin-login-badge"><ShieldCheck size={13} /> Tempo admin</span>
        <h1 className="gate-title">{title}</h1>
        <p className="gate-sub">{sub}</p>

        <label className="field-label">Email
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username"
            readOnly={step === 'code'} required />
        </label>

        {mode === 'login' && step === 'code' && (
          <label className="field-label">Sign-in code from your email
            <input className="input pin-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" autoFocus
              value={code} onChange={(e) => setCode(digits(e.target.value))} required />
          </label>
        )}

        {mode === 'login' && step === 'email' && (
          <label className="field-label">PIN (6 digits)
            <input className="input pin-input" type="password" inputMode="numeric" autoComplete="current-password" maxLength={6}
              pattern="\d{6}" value={pin} onChange={(e) => setPin(digits(e.target.value))} required />
          </label>
        )}

        {mode === 'recover' && step === 'code' && (
          <>
            <label className="field-label">Code from your email
              <input className="input pin-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}"
                value={code} onChange={(e) => setCode(digits(e.target.value))} required />
            </label>
            <label className="field-label">New 6-digit PIN
              <input className="input pin-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6}
                pattern="\d{6}" value={pin} onChange={(e) => setPin(digits(e.target.value))} required />
            </label>
            <label className="field-label">Confirm PIN
              <input className="input pin-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6}
                pattern="\d{6}" value={pin2} onChange={(e) => setPin2(digits(e.target.value))} required />
            </label>
          </>
        )}

        {notice && <p className="admin-login-notice" role="status">{notice}</p>}
        {error && <p className="gate-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-accent btn-block btn-lg" disabled={busy}>
          {busy ? <Spinner /> : mode === 'login' ? (step === 'email' ? 'Continue' : 'Sign in') : step === 'email' ? 'Send my code' : 'Save PIN'}
        </button>

        {mode === 'recover' && step === 'code' && (
          <button type="button" className="gate-link" disabled={cooldown > 0 || busy}
            onClick={() => { setError(''); void startRecover(email).then(() => setCooldown(60)).catch(() => undefined); }}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
          </button>
        )}
        {mode === 'login' && step === 'code' && (
          <button type="button" className="gate-link" onClick={() => switchMode('login')}>Start again</button>
        )}
        <button type="button" className="gate-link" onClick={() => switchMode(mode === 'login' ? 'recover' : 'login')}>
          {mode === 'login' ? 'Forgot your PIN?' : 'Back to sign in'}
        </button>
      </form>
    </div>
  );
}
