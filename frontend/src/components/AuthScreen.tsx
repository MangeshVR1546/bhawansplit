import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { DemoUser, User } from '../types';
import { EyeIcon, EyeOffIcon } from './Icons';

interface AuthScreenProps {
  onAuthenticated: (token: string, user: User, devVerificationCode?: string | null) => void;
}

const BHAWANS = [
  'Rajendra Bhawan',
  'Radhakrishnan Bhawan',
  'Cautley Bhawan',
  'Ganga Bhawan',
  'Govind Bhawan',
  'Jawahar Bhawan',
  'Ravindra Bhawan',
  'Azad Bhawan',
  'Sarojini Bhawan',
  'Kasturba Bhawan',
  'Indira Bhawan',
  'Vigyan Kunj',
];

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [demoUsers, setDemoUsers] = useState<DemoUser[]>([]);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [bhawan, setBhawan] = useState('Rajendra Bhawan');
  const [roomNo, setRoomNo] = useState('');
  const [upiId, setUpiId] = useState('');

  // Password reset state
  const [resetStage, setResetStage] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devResetHint, setDevResetHint] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDemoUsers()
      .then(setDemoUsers)
      .catch(() => setDemoUsers([]));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        if (resetStage === 'request') {
          const res = await api.forgotPassword(email);
          setInfoMessage(res.message);
          setDevResetHint(res.dev_code ?? null);
          setResetStage('confirm');
        } else {
          const res = await api.resetPassword({
            email,
            code: resetCode,
            new_password: newPassword,
          });
          setInfoMessage(res.message);
          setDevResetHint(null);
          setResetCode('');
          setNewPassword('');
          setResetStage('request');
          setMode('login');
        }
        return;
      }

      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({
              name,
              email,
              password,
              bhawan,
              room_no: roomNo,
              upi_id: upiId,
            });
      onAuthenticated(res.access_token, res.user, res.dev_verification_code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach server. Is FastAPI running?');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async (demoEmail: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.login(demoEmail, 'hostel123');
      onAuthenticated(res.access_token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-intro">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            ₹
          </span>
          <span className="brand-name">BhawanSplit</span>
        </div>
        <h1 className="auth-headline">
          Split hostel bills cleanly, down to the last <mark>paisa</mark>.
        </h1>
        <p className="auth-lede">
          Track room Wi-Fi, tapri chai, mess extras, and weekend trips with IIT-R wingmates.
          Greedy debt simplification turns messy IOUs into the fewest possible UPI transfers.
        </p>

        {demoUsers.length > 0 && (
          <div className="demo-box">
            <h2 className="demo-heading">Try instantly as an IIT-R roommate</h2>
            <p className="demo-sub">
              Pre-seeded groups with live expenses. Password for all demo accounts:{' '}
              <code className="mono">hostel123</code>
            </p>
            <div className="demo-grid">
              {demoUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="demo-pill"
                  disabled={submitting}
                  onClick={() => handleDemoSignIn(u.email)}
                >
                  <span className="demo-pill-name">{u.name}</span>
                  <span className="demo-pill-meta">
                    {u.bhawan} {u.room_no}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="auth-card" aria-label="Account access">
        <div role="tablist" aria-label="Authentication mode" className="tablist">
          <button
            type="button"
            role="tab"
            id="tab-login"
            aria-selected={mode === 'login'}
            className="tab-btn"
            onClick={() => {
              setMode('login');
              setError(null);
              setInfoMessage(null);
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            id="tab-signup"
            aria-selected={mode === 'signup'}
            className="tab-btn"
            onClick={() => {
              setMode('signup');
              setError(null);
              setInfoMessage(null);
            }}
          >
            Create account
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="stack-form"
          aria-labelledby={mode === 'signup' ? 'tab-signup' : 'tab-login'}
        >
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="auth-name">
                Full name <span className="req-note">(required)</span>
              </label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-email">
              Email <span className="req-note">(required)</span>
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              placeholder="name@iitr.ac.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          {mode !== 'forgot' && (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="auth-password">
                  Password <span className="req-note">(required)</span>
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setMode('forgot');
                      setResetStage('request');
                      setError(null);
                      setInfoMessage(null);
                      setDevResetHint(null);
                    }}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="input-with-action">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="input-icon-btn"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>
          )}

          {mode === 'forgot' && resetStage === 'confirm' && (
            <>
              <div className="field">
                <label htmlFor="reset-code">
                  6-digit reset code <span className="req-note">(required)</span>
                </label>
                <input
                  id="reset-code"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  required
                  placeholder="123456"
                  className="mono"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="reset-new-pw">
                  New password <span className="req-note">(required)</span>
                </label>
                <input
                  id="reset-new-pw"
                  name="new_password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
            </>
          )}

          {mode === 'signup' && (
            <>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="auth-bhawan">Bhawan</label>
                  <select
                    id="auth-bhawan"
                    name="bhawan"
                    value={bhawan}
                    onChange={(e) => setBhawan(e.target.value)}
                  >
                    {BHAWANS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="auth-room">Room number</label>
                  <input
                    id="auth-room"
                    name="room_no"
                    type="text"
                    placeholder="Room no."
                    value={roomNo}
                    onChange={(e) => setRoomNo(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="auth-upi">UPI ID (optional, for instant settle links)</label>
                <input
                  id="auth-upi"
                  name="upi_id"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="yourname@okicici"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="form-status" role="status" aria-live="polite">
            {error && <p className="error-banner">{error}</p>}
            {infoMessage && (
              <p className="info-banner">
                {infoMessage}
                {devResetHint ? ` (Local dev code: ${devResetHint})` : ''}
              </p>
            )}
          </div>

          <button type="submit" className="btn btn--primary btn--full" disabled={submitting}>
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign in to ledger'
                : mode === 'signup'
                  ? 'Create account'
                  : resetStage === 'request'
                    ? 'Send reset code'
                    : 'Set new password'}
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setMode('login');
                setResetStage('request');
                setError(null);
              }}
            >
              Back to sign in
            </button>
          )}
        </form>
      </section>
    </main>
  );
};
