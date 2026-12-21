import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { fetchManagerSession, logoutManager } from '../lib/api.js';
import ManagerLogin from './ManagerLogin.jsx';

export default function ManagerLayout() {
  const [session, setSession] = useState({ loading: true, authenticated: false, pinConfigured: true });
  const [error, setError] = useState('');

  const refreshSession = useCallback(async () => {
    const data = await fetchManagerSession();
    setSession({
      loading: false,
      authenticated: Boolean(data.authenticated),
      pinConfigured: Boolean(data.pinConfigured),
    });
    return data;
  }, []);

  useEffect(() => {
    refreshSession().catch((err) => {
      setError(err.message);
      setSession({ loading: false, authenticated: false, pinConfigured: true });
    });
  }, [refreshSession]);

  async function handleLogout() {
    setError('');
    try {
      await logoutManager();
      await refreshSession();
    } catch (err) {
      setError(err.message);
    }
  }

  if (session.loading) {
    return (
      <div className="app-shell manager-shell">
        <p className="loading-state">בודק הרשאת מנהל…</p>
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <>
        {error ? (
          <div className="app-shell">
            <div className="banner banner-error">{error}</div>
          </div>
        ) : null}
        <ManagerLogin pinConfigured={session.pinConfigured} onLoggedIn={refreshSession} />
      </>
    );
  }

  return (
    <div className="app-shell manager-shell">
      <header className="manager-header">
        <div>
          <p className="eyebrow">גולדה נתניה · פיאנו והארי</p>
          <h1>ניהול ודוחות</h1>
        </div>
        <div className="manager-header-actions">
          <NavLink className="text-link" to="/">
            חזרה לצ׳קליסט
          </NavLink>
          <button type="button" className="btn btn-ghost btn-small" onClick={handleLogout}>
            התנתק
          </button>
        </div>
      </header>
      {error ? <div className="banner banner-error">{error}</div> : null}
      <nav className="manager-tabs">
        <NavLink to="/manage/reports" className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
          דוחות סגירה
        </NavLink>
        <NavLink to="/manage/editor" className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
          עריכת צ׳קליסט
        </NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
