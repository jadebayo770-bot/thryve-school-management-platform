import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { api, errText, roleHome } from '../api';
import { useAuth } from '../auth';
import { Btn, Field, Notice } from '../components/ui';

function AuthArt() {
  return (
    <section className="auth-art">
      <div className="brand brand-light">
        <span className="brand-mark"><span /></span>
        <span className="brand-text"><strong>THRYVE</strong><small>School Platform</small></span>
      </div>
      <div className="auth-art-copy">
        <span className="eyebrow"><Sparkles size={13} /> One platform. Every school.</span>
        <h1>Run your school with <span>clarity</span> and calm.</h1>
        <p>THRYVE brings admissions, attendance, results, timetables and fees into one beautifully simple workspace for every school community.</p>
        <div className="auth-feature-row">
          <span className="auth-feature"><ShieldCheck size={14} /> Isolated school data</span>
          <span className="auth-feature"><CheckCircle2 size={14} /> Five tailored portals</span>
          <span className="auth-feature"><Sparkles size={14} /> Built for real school days</span>
        </div>
      </div>
      <div className="auth-art-foot"><span>THRYVE School Management Platform</span><span>Operated by Thryve Digital Agency</span></div>
    </section>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await login(email.trim(), password);
      navigate(roleHome(user.role), { replace: true });
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const useDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('Thryve#2026');
    setError('');
  };

  return (
    <div className="auth-page">
      <AuthArt />
      <section className="auth-form-side">
        <form className="auth-form" onSubmit={submit}>
          <div className="brand">
            <span className="brand-mark"><span /></span>
            <span className="brand-text"><strong>THRYVE</strong><small>School Platform</small></span>
          </div>
          <h2>Welcome back</h2>
          <p>Sign in with the account your school created for you. Your workspace opens automatically.</p>
          {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
          <div className="auth-fields">
            <Field label="Email address" required>
              <div style={{ position: 'relative' }}>
                <Mail size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--faint)' }} />
                <input className="input" style={{ paddingLeft: 38 }} type="email" autoComplete="email" placeholder="you@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
            </Field>
            <Field label="Password" required>
              <div style={{ position: 'relative' }}>
                <LockKeyhole size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--faint)' }} />
                <input className="input" style={{ paddingLeft: 38, paddingRight: 44 }} type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" className="icon-btn" style={{ position: 'absolute', right: 2, top: 2, width: 38, height: 38 }} onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </div>
            </Field>
            <div className="auth-meta">
              <span className="muted small">Sessions end automatically for your security.</span>
              <Link className="link" to="/forgot-password">Forgot password?</Link>
            </div>
            <Btn type="submit" variant="dark" size="lg" loading={busy} icon={ArrowRight} className="full">Sign in to my workspace</Btn>
          </div>
          {import.meta.env.DEV && (
            <div className="auth-demo">
              <strong>Development demo accounts</strong>
              Password for all school users: <span className="mono">Thryve#2026</span>
              <div className="demo-grid">
                <button type="button" className="demo-btn" onClick={() => useDemo('platform@thryve.test')}>Platform admin<small>platform@thryve.test</small></button>
                <button type="button" className="demo-btn" onClick={() => useDemo('admin@carisse.test')}>School admin<small>admin@carisse.test</small></button>
                <button type="button" className="demo-btn" onClick={() => useDemo('stf-001@carisse.test')}>Teacher<small>stf-001@carisse.test</small></button>
                <button type="button" className="demo-btn" onClick={() => useDemo('parent1@carisse.test')}>Parent<small>parent1@carisse.test</small></button>
                <button type="button" className="demo-btn" onClick={() => useDemo('student1@carisse.test')}>Student<small>student1@carisse.test</small></button>
                <button type="button" className="demo-btn" onClick={() => useDemo('admin@christacademy.test')}>Second school<small>admin@christacademy.test</small></button>
              </div>
            </div>
          )}
          <div className="auth-divider">THRYVE School Management Platform</div>
        </form>
      </section>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resetToken, setResetToken] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const data = await api<{ message: string; resetToken?: string }>('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
      setMessage(data.message);
      if (data.resetToken) setResetToken(data.resetToken);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <AuthArt />
      <section className="auth-form-side">
        <div className="auth-form">
          <Link to="/login" className="auth-back"><ArrowLeft size={15} /> Back to sign in</Link>
          <div className="brand"><span className="brand-mark"><span /></span><span className="brand-text"><strong>THRYVE</strong><small>School Platform</small></span></div>
          <h2>Reset your password</h2>
          <p>Enter the email linked to your account. If it exists, we will create a secure reset link that expires in 30 minutes.</p>
          {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
          {message && <div className="mb-16"><Notice tone="success">{message}{resetToken && <div className="mt-8"><Link className="btn btn-dark btn-sm" to={`/reset-password?token=${encodeURIComponent(resetToken)}`}>Open development reset link</Link><p className="tiny muted mt-8">Email delivery is not configured, so the link is shown only in development mode.</p></div>}</Notice></div>}
          <form className="auth-fields" onSubmit={submit}>
            <Field label="Email address" required>
              <input className="input" type="email" autoComplete="email" placeholder="you@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Btn type="submit" variant="dark" size="lg" loading={busy} icon={KeyRound} className="full">Create reset link</Btn>
          </form>
        </div>
      </section>
    </div>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) { setError('The two passwords do not match'); return; }
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
      setTimeout(() => navigate('/login'), 1800);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <AuthArt />
      <section className="auth-form-side">
        <div className="auth-form">
          <Link to="/login" className="auth-back"><ArrowLeft size={15} /> Back to sign in</Link>
          <div className="brand"><span className="brand-mark"><span /></span><span className="brand-text"><strong>THRYVE</strong><small>School Platform</small></span></div>
          <h2>Choose a new password</h2>
          <p>Use at least 8 characters with a letter and a number. Resetting your password signs out other sessions.</p>
          {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
          {done ? (
            <Notice tone="success">Password updated. Redirecting you to sign in...</Notice>
          ) : (
            <form className="auth-fields" onSubmit={submit}>
              {!params.get('token') && (
                <Field label="Reset token" required><input className="input" value={token} onChange={(e) => setToken(e.target.value)} required /></Field>
              )}
              <Field label="New password" required hint="Minimum 8 characters, including a letter and a number.">
                <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
              </Field>
              <Field label="Confirm new password" required>
                <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} />
              </Field>
              <Btn type="submit" variant="dark" size="lg" loading={busy} className="full">Update password</Btn>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
