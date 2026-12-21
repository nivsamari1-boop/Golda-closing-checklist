import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchReports } from '../lib/api.js';
import { BRANCH_LIST } from '../lib/branches.js';
import { formatIsraelDateTime } from '../lib/time.js';

export default function ReportsPage() {
  const [date, setDate] = useState('');
  const [q, setQ] = useState('');
  const [branch, setBranch] = useState('');
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchReports({ date, q, branch })
      .then((data) => {
        if (!cancelled) setReports(data.reports);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [date, q, branch]);

  return (
    <section className="manager-panel">
      <div className="branch-filter" role="tablist" aria-label="סינון לפי סניף">
        <button
          type="button"
          role="tab"
          aria-selected={!branch}
          className={`branch-switch ${!branch ? 'active' : ''}`}
          onClick={() => setBranch('')}
        >
          כל הסניפים
        </button>
        {BRANCH_LIST.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={branch === item.id}
            className={`branch-switch ${branch === item.id ? 'active' : ''}`}
            onClick={() => setBranch(item.id)}
          >
            {item.shortName}
          </button>
        ))}
      </div>
      <div className="filters card">
        <label>
          סינון לפי תאריך
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label>
          חיפוש לפי עובד או אחמ״ש
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="שם עובד או אחמ״ש"
          />
        </label>
      </div>

      {error ? <div className="banner banner-error">{error}</div> : null}
      {loading ? <p className="loading-state">טוען דוחות…</p> : null}
      {!loading && reports.length === 0 ? (
        <div className="card empty-state">עדיין אין דוחות סגירה להצגה.</div>
      ) : null}

      <div className="report-list">
        {reports.map((report) => (
          <Link key={report.id} to={`/manage/reports/${report.id}`} className="card report-card">
            <div>
              <strong>{formatIsraelDateTime(report.submittedAt)}</strong>
              <p>
                עובדים: {report.employeeNames} · אחמ״ש: {report.shiftManager}
              </p>
              <span className="branch-badge">{report.branchName}</span>
            </div>
            <div className="report-meta">
              <span>
                <bdi dir="ltr">
                  {report.checkedCount}/{report.taskCount}
                </bdi>{' '}
                משימות
              </span>
              <span>{report.photoCount} תמונות</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
