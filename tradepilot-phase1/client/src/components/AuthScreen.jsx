import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Eye, EyeOff } from 'lucide-react';
import { api } from '../lib/api.js';

export function AuthScreen({ onAuth }) {
  const initialPath = window.location.pathname;
  const [mode, setMode] = useState(
    initialPath === '/verify-email' ? 'verify'
      : initialPath === '/reset-password' ? 'reset'
        : 'login'
  );
  const [form, setForm] = useState({ username: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const verificationStarted = useRef(false);
  const token = new URLSearchParams(window.location.search).get('token') || '';

  const update = (key) => (e) =>
    setForm((v) => ({ ...v, [key]: e.target.value }));

  useEffect(() => {
    if (mode !== 'verify' || verificationStarted.current) return;

    verificationStarted.current = true;

    if (!token) {
      setError('This verification link is missing its token.');
      return;
    }

    setBusy(true);
    api.post('/auth/verify-email', { token })
      .then(() => {
        window.history.replaceState({}, '', '/');
        setMode('login');
        setMessage('Your email has been verified. You can now sign in.');
      })
      .catch((err) => setError(err.message))
      .finally(() => setBusy(false));
  }, [mode, token]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);

    try {
      if (mode === 'login') {
        const result = await api.post('/auth/login', {
          email: form.email,
          password: form.password
        });
        onAuth(result.user);
      } else if (mode === 'register') {
        await api.post('/auth/register', form);
        setMode('login');
        setForm((v) => ({ ...v, password: '' }));
        setMessage('Account created. Check your inbox for the email verification link before signing in.');
      } else if (mode === 'forgot') {
        await api.post('/auth/forgot-password', { email: form.email });
        setMessage('If an active account exists for that email, a password reset link will be sent.');
      } else if (mode === 'reset') {
        if (!token) throw new Error('This password reset link is missing its token.');

        await api.post('/auth/reset-password', {
          token,
          password: form.password
        });

        window.history.replaceState({}, '', '/');
        setMode('login');
        setForm((v) => ({ ...v, password: '' }));
        setMessage('Your password has been reset. You can now sign in with your new password.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const titles = {
    login: 'Welcome back',
    register: 'Create your account',
    forgot: 'Reset your password',
    reset: 'Choose a new password',
    verify: 'Verify your email'
  };

  const descriptions = {
    login: 'A clearer process for every trading decision.',
    register: 'Start building a more disciplined trading process.',
    forgot: 'Enter your account email to receive a password reset link.',
    reset: 'Choose a new password for your TradePilot account.',
    verify: 'We are verifying your email address.'
  };

  return (
    <main className="auth-bg flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-[430px]">
        <div className="mb-9 flex justify-center">
          <div className="flex items-center gap-3">
            <img src="/tp-mark.svg" className="h-10 w-10 rounded-xl" alt="TradePilot TP logo" />
            <div>
              <div className="text-[17px] font-semibold tracking-wide text-tp-white">
                Trade<span className="text-tp-gold">Pilot</span>
              </div>
              <div className="text-[10px] uppercase tracking-[.22em] text-tp-muted">
                Trading intelligence
              </div>
            </div>
          </div>
        </div>

        <section className="panel rounded-2xl p-7 sm:p-9">
          <div className="mb-7">
            <p className="eyebrow">YOUR EDGE STARTS HERE</p>
            <h1 className="mt-2 text-2xl font-semibold text-tp-white">
              {titles[mode]}
            </h1>
            <p className="mt-2 text-sm text-tp-muted">
              {descriptions[mode]}
            </p>
          </div>

          {mode === 'verify' ? (
            <div className="space-y-4">
              {busy && <p className="text-sm text-tp-muted">Verifying your email…</p>}
              {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
              {!busy && (
                <button
                  type="button"
                  className="gold-button w-full"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                >
                  Back to sign in <ArrowUpRight size={16} />
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {mode === 'register' && (
                <label className="field-label">
                  Username
                  <input
                    className="field"
                    value={form.username}
                    onChange={update('username')}
                    minLength="2"
                    maxLength="40"
                    required
                    autoComplete="username"
                  />
                </label>
              )}

              {mode !== 'reset' && (
                <label className="field-label">
                  Email address
                  <input
                    className="field"
                    type="email"
                    value={form.email}
                    onChange={update('email')}
                    required
                    autoComplete="email"
                  />
                </label>
              )}

              {(mode === 'login' || mode === 'register' || mode === 'reset') && (
                <label className="field-label">
                  {mode === 'reset' ? 'New password' : 'Password'}
                  <div className="relative">
                    <input
                      className="field pr-12"
                      type={showPassword ? 'text' : 'password'}
                      value={form.password}
                      onChange={update('password')}
                      minLength={mode === 'login' ? 1 : 10}
                      maxLength="128"
                      required
                      autoComplete={
                        mode === 'login' ? 'current-password' : 'new-password'
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      className="absolute inset-y-0 right-3 flex items-center text-tp-muted hover:text-tp-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tp-gold rounded"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>
              )}

              {mode === 'register' && (
                <p className="text-xs leading-5 text-tp-muted">
                  Use at least 10 characters. Your password is securely hashed before storage.
                </p>
              )}

              {mode === 'reset' && (
                <p className="text-xs leading-5 text-tp-muted">
                  Use at least 10 characters.
                </p>
              )}

              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  {error}
                </p>
              )}

              {message && (
                <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                  {message}
                </p>
              )}

              <button disabled={busy} className="gold-button w-full">
                {busy ? 'Please wait…'
                  : mode === 'login' ? 'Sign in'
                    : mode === 'register' ? 'Create account'
                      : mode === 'forgot' ? 'Send reset link'
                        : 'Reset password'}
                <ArrowUpRight size={16} />
              </button>
            </form>
          )}

          {mode !== 'verify' && (
            <div className="mt-6 space-y-3 text-center text-sm text-tp-muted">
              {mode === 'login' && (
                <>
                  <button
                    type="button"
                    className="font-medium text-tp-gold hover:text-tp-goldLight"
                    onClick={() => { setMode('forgot'); setError(''); setMessage(''); }}
                  >
                    Forgot password?
                  </button>
                  <div>
                    Don't have an account?
                    <button
                      type="button"
                      className="ml-2 font-medium text-tp-gold hover:text-tp-goldLight"
                      onClick={() => { setMode('register'); setError(''); setMessage(''); }}
                    >
                      Create one
                    </button>
                  </div>
                </>
              )}

              {mode === 'register' && (
                <div>
                  Already registered?
                  <button
                    type="button"
                    className="ml-2 font-medium text-tp-gold hover:text-tp-goldLight"
                    onClick={() => { setMode('login'); setError(''); setMessage(''); }}
                  >
                    Sign in
                  </button>
                </div>
              )}

              {(mode === 'forgot' || mode === 'reset') && (
                <button
                  type="button"
                  className="font-medium text-tp-gold hover:text-tp-goldLight"
                  onClick={() => { setMode('login'); setError(''); setMessage(''); }}
                >
                  Back to sign in
                </button>
              )}
            </div>
          )}
        </section>

        <p className="mt-6 text-center text-xs text-tp-muted">
          Your trading data is private to your account.
        </p>
      </div>
    </main>
  );
}
