import { NavLink, Outlet } from 'react-router-dom';

export default function ManagerLayout() {
  return (
    <div className="app-shell manager-shell">
      <header className="manager-header">
        <div>
          <p className="eyebrow">גולדה פיאנו · נתניה</p>
          <h1>ניהול ודוחות</h1>
        </div>
        <NavLink className="text-link" to="/">
          חזרה לצ׳קליסט
        </NavLink>
      </header>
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
