import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchReports } from '../lib/api.js';
import { formatIsraelDateTime } from '../lib/time.js';

export default function ReportsPage() {
  const [date, setDate] = useState('');
  const [q, setQ] = useState('');
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchReports({ date, q })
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
  }, [date, q]);

  return (
    <section className="manager-panel">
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
