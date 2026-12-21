import { Link, useLocation, useParams } from 'react-router-dom';
import { DEFAULT_BRANCH_ID, branchChecklistPath, getBranch } from '../lib/branches.js';
import { formatIsraelDateTime } from '../lib/time.js';

export default function SuccessPage() {
  const { id } = useParams();
  const location = useLocation();
  const submittedAt = location.state?.submittedAt;
  const branch = getBranch(location.state?.branchId) || getBranch(DEFAULT_BRANCH_ID);

  return (
    <main className="app-shell success-screen">
      <div className="success-card">
        <div className="success-mark" aria-hidden="true">
          ✓
        </div>
        <p className="eyebrow">{branch.eyebrow}</p>
        <h1>הסגירה נשלחה בהצלחה</h1>
        <p>הצ׳קליסט נשמר בדוחות הסגירה וזמין לניהול הסניף.</p>
        {submittedAt ? <p className="muted">{formatIsraelDateTime(submittedAt)}</p> : null}
        <p className="muted">מספר דוח: {id}</p>
        <div className="success-actions">
          <Link className="btn btn-gold" to={branchChecklistPath(branch.id)}>
            צ׳קליסט חדש
          </Link>
          <Link className="btn btn-ghost" to={`/manage/reports/${id}`}>
            צפייה בדוח
          </Link>
        </div>
      </div>
    </main>
  );
}
