import { useState } from 'react';
import { Link } from 'react-router-dom';
import { loginManager } from '../lib/api.js';

export default function ManagerLogin({ pinConfigured, onLoggedIn }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!pinConfigured || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      await loginManager(pin.trim());
      setPin('');
      await onLoggedIn();
    } catch (err) {
      setError(err.message || 'הקוד שגוי. נסו שוב.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="app-shell manager-shell login-shell">
      <header className="manager-header">
        <div>
          <p className="eyebrow">גולדה נתניה · פיאנו והארי</p>
          <h1>כניסת מנהל</h1>
        </div>
        <Link className="text-link" to="/">
          חזרה לצ׳קליסט
        </Link>
      </header>

      <section className="card login-card">
        {!pinConfigured ? (
          <div className="banner banner-error">קוד מנהל לא הוגדר עדיין בשרת</div>
        ) : (
          <p className="muted">הזינו את קוד המנהל כדי לצפות בדוחות ולערוך את הצ׳קליסט.</p>
        )}

        <form onSubmit={handleSubmit}>
          <label>
            קוד מנהל
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              autoFocus
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              disabled={!pinConfigured || submitting}
              placeholder="••••"
            />
          </label>
          {error ? <div className="banner banner-error">{error}</div> : null}
          <button type="submit" className="btn btn-gold btn-submit" disabled={!pinConfigured || submitting || !pin.trim()}>
            {submitting ? 'בודק קוד…' : 'כניסה'}
          </button>
        </form>
      </section>
    </div>
  );
}
