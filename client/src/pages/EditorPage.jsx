import { useEffect, useState } from 'react';
import {
  createSection,
  createTask,
  deleteSection,
  deleteTask,
  fetchChecklist,
  moveSection,
  moveTask,
  updateSection,
  updateTask,
} from '../lib/api.js';
import { BRANCH_LIST, DEFAULT_BRANCH_ID, getBranch } from '../lib/branches.js';

export default function EditorPage() {
  const [branchId, setBranchId] = useState(DEFAULT_BRANCH_ID);
  const [sections, setSections] = useState([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newTaskTitles, setNewTaskTitles] = useState({});
  const branch = getBranch(branchId);

  async function reload(nextBranchId = branchId) {
    const data = await fetchChecklist(nextBranchId);
    setSections(data.sections);
  }

  useEffect(() => {
    reload(branchId).catch((err) => setError(err.message));
  }, [branchId]);

  async function run(action, successMessage) {
    setError('');
    try {
      await action();
      await reload(branchId);
      setStatus(successMessage);
      setTimeout(() => setStatus(''), 1600);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="manager-panel">
      <div className="branch-filter" role="tablist" aria-label="בחירת סניף לעריכה">
        {BRANCH_LIST.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={branchId === item.id}
            className={`branch-switch ${branchId === item.id ? 'active' : ''}`}
            onClick={() => setBranchId(item.id)}
          >
            {item.shortName}
          </button>
        ))}
      </div>
      <div className="card">
        <h2>עריכת תחנות ומשימות · {branch?.name}</h2>
        <p className="muted">השינויים נשמרים מיד וחלים על סגירות חדשות. דוחות שכבר נשלחו נשארים כמו שהם.</p>
        {status ? <div className="banner banner-ok">{status}</div> : null}
        {error ? <div className="banner banner-error">{error}</div> : null}
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!newSectionTitle.trim()) return;
            run(async () => {
              await createSection(newSectionTitle.trim(), branchId);
              setNewSectionTitle('');
            }, 'התחנה נוספה');
          }}
        >
          <input
            value={newSectionTitle}
            onChange={(event) => setNewSectionTitle(event.target.value)}
            placeholder="שם תחנה חדשה"
          />
          <button type="submit" className="btn btn-gold">
            הוספת תחנה
          </button>
        </form>
      </div>

      {sections.map((section, sectionIndex) => (
        <article key={section.id} className="card editor-section">
          <div className="editor-section-head">
            <input
              defaultValue={section.title}
              onBlur={(event) => {
                const title = event.target.value.trim();
                if (title && title !== section.title) {
                  run(() => updateSection(section.id, title), 'שם התחנה עודכן');
                }
              }}
            />
            <div className="editor-actions">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={sectionIndex === 0}
                onClick={() => run(() => moveSection(section.id, 'up'), 'הסדר עודכן')}
              >
                למעלה
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                disabled={sectionIndex === sections.length - 1}
                onClick={() => run(() => moveSection(section.id, 'down'), 'הסדר עודכן')}
              >
                למטה
              </button>
              <button
                type="button"
                className="btn btn-danger btn-small"
                onClick={() => {
                  if (window.confirm(`למחוק את התחנה "${section.title}" וכל המשימות שלה?`)) {
                    run(() => deleteSection(section.id), 'התחנה נמחקה');
                  }
                }}
              >
                מחיקת תחנה
              </button>
            </div>
          </div>

          <ul className="editor-tasks">
            {section.tasks.map((task, taskIndex) => (
              <li key={task.id}>
                <input
                  defaultValue={task.title}
                  onBlur={(event) => {
                    const title = event.target.value.trim();
                    if (title && title !== task.title) {
                      run(() => updateTask(task.id, { title }), 'המשימה עודכנה');
                    }
                  }}
                />
                <button
                  type="button"
                  className={`photo-toggle ${task.requiresPhoto ? 'on' : ''}`}
                  onClick={() =>
                    run(
                      () => updateTask(task.id, { requiresPhoto: !task.requiresPhoto }),
                      task.requiresPhoto ? 'דרישת התמונה בוטלה' : 'נוספה דרישת תמונה',
                    )
                  }
                >
                  נדרשת תמונה
                </button>
                <div className="editor-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={taskIndex === 0}
                    onClick={() => run(() => moveTask(task.id, 'up'), 'הסדר עודכן')}
                  >
                    למעלה
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={taskIndex === section.tasks.length - 1}
                    onClick={() => run(() => moveTask(task.id, 'down'), 'הסדר עודכן')}
                  >
                    למטה
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    onClick={() => {
                      if (window.confirm(`למחוק את המשימה "${task.title}"?`)) {
                        run(() => deleteTask(task.id), 'המשימה נמחקה');
                      }
                    }}
                  >
                    מחיקה
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const title = (newTaskTitles[section.id] || '').trim();
              if (!title) return;
              run(async () => {
                await createTask(section.id, title, false);
                setNewTaskTitles((current) => ({ ...current, [section.id]: '' }));
              }, 'המשימה נוספה');
            }}
          >
            <input
              value={newTaskTitles[section.id] || ''}
              onChange={(event) =>
                setNewTaskTitles((current) => ({ ...current, [section.id]: event.target.value }))
              }
              placeholder="משימה חדשה בתחנה זו"
            />
            <button type="submit" className="btn btn-gold">
              הוספת משימה
            </button>
          </form>
        </article>
      ))}
    </section>
  );
}
