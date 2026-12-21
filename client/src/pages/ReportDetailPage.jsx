import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Lightbox from '../components/Lightbox.jsx';
import { fetchReport } from '../lib/api.js';
import { formatIsraelDateTime } from '../lib/time.js';

export default function ReportDetailPage() {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [lightbox, setLightbox] = useState(null);

  useEffect(() => {
    fetchReport(id)
      .then(setReport)
      .catch((err) => setError(err.message));
  }, [id]);

  const photos = useMemo(() => {
    if (!report) return [];
    return report.sections.flatMap((section) =>
      section.tasks.flatMap((task) =>
        (task.photos || []).map((photo) => ({
          ...photo,
          taskTitle: task.title,
          sectionTitle: section.title,
        })),
      ),
    );
  }, [report]);

  async function copyWhatsApp() {
    if (!report) return;
    const lines = [
      `צ׳ק ליסט סגירה – ${report.branchName || 'גולדה'}`,
      `תאריך: ${formatIsraelDateTime(report.submittedAt)}`,
      `עובדים: ${report.employeeNames}`,
      `אחמ״ש: ${report.shiftManager}`,
      `הערות וחוסרים למשמרת בוקר: ${report.notes || 'אין'}`,
      '',
      ...report.sections.map((section) => {
        const done = section.tasks.filter((task) => task.checked).length;
        return `${section.title}: ${done}/${section.tasks.length}`;
      }),
      '',
      `תמונות שצורפו: ${photos.length}`,
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (error) {
    return (
      <section className="manager-panel">
        <div className="banner banner-error">{error}</div>
        <Link to="/manage/reports">חזרה לרשימת הדוחות</Link>
      </section>
    );
  }

  if (!report) {
    return (
      <section className="manager-panel">
        <p className="loading-state">טוען דוח…</p>
      </section>
    );
  }

  return (
    <section className="manager-panel">
      <Link className="text-link" to="/manage/reports">
        חזרה לכל הדוחות
      </Link>
      <article className="card report-detail">
        <p className="eyebrow">דוח סגירה #{report.id}</p>
        <span className="branch-badge">{report.branchName}</span>
        <h2>{formatIsraelDateTime(report.submittedAt)}</h2>
        <p>
          עובדים: <strong>{report.employeeNames}</strong>
        </p>
        <p>
          אחמ״ש: <strong>{report.shiftManager}</strong>
        </p>
        <div className="notes-box">
          <h3>הערות וחוסרים למשמרת בוקר</h3>
          <p>{report.notes || 'לא נרשמו הערות.'}</p>
        </div>
        <button type="button" className="btn btn-gold" onClick={copyWhatsApp}>
          {copied ? 'הסיכום הועתק' : 'העתק סיכום לוואטסאפ'}
        </button>
      </article>

      {photos.length ? (
        <section className="card">
          <h2>גלריית תמונות</h2>
          <div className="gallery-grid">
            {photos.map((photo) => (
              <button
                key={`${photo.id}-${photo.taskTitle}`}
                type="button"
                className="gallery-item"
                onClick={() => setLightbox(photo)}
              >
                <img src={photo.url} alt={photo.taskTitle} />
                <span>{photo.taskTitle}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {report.sections.map((section) => (
        <section key={section.id} className="card">
          <h2>
            {section.title}{' '}
            <span className="badge">
              {section.tasks.filter((task) => task.checked).length}/{section.tasks.length}
            </span>
          </h2>
          <ul className="report-tasks">
            {section.tasks.map((task) => (
              <li key={task.id} className={task.checked ? 'done' : 'missing'}>
                <span>{task.checked ? '✓' : '○'}</span>
                <div>
                  <p>{task.title}</p>
                  {task.requiresPhoto ? <small>נדרשה תמונה</small> : null}
                  {(task.photos || []).length ? (
                    <div className="thumb-row">
                      {task.photos.map((photo) => (
                        <button
                          key={photo.id}
                          type="button"
                          className="thumb-open"
                          onClick={() =>
                            setLightbox({
                              ...photo,
                              taskTitle: task.title,
                              sectionTitle: section.title,
                            })
                          }
                        >
                          <img src={photo.url} alt={task.title} />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <Lightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </section>
  );
}
