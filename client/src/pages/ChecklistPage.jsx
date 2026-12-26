import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BranchSwitcher from '../components/BranchSwitcher.jsx';
import Lightbox from '../components/Lightbox.jsx';
import { deletePhoto, fetchChecklist, submitReport, uploadPhoto } from '../lib/api.js';
import { DEFAULT_BRANCH_ID, branchChecklistPath, getBranch } from '../lib/branches.js';
import { compressImage } from '../lib/compress.js';
import { clearDraft, loadDraft, pruneDraftToChecklist, saveDraft } from '../lib/draft.js';
import { formatIsraelLongDate, israelDateString } from '../lib/time.js';

export default function ChecklistPage({ branchId: routeBranchId, lockedBranch = false }) {
  const navigate = useNavigate();
  const [branchId, setBranchId] = useState(routeBranchId || DEFAULT_BRANCH_ID);
  const branch = getBranch(branchId) || getBranch(DEFAULT_BRANCH_ID);
  const [sections, setSections] = useState([]);
  const [draft, setDraft] = useState(() => loadDraft(israelDateString(), routeBranchId || DEFAULT_BRANCH_ID));
  const [openSections, setOpenSections] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [uploadingTaskId, setUploadingTaskId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [missing, setMissing] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const taskRefs = useRef({});
  const sectionRefs = useRef({});

  useEffect(() => {
    setBranchId(routeBranchId || DEFAULT_BRANCH_ID);
  }, [routeBranchId]);

  useEffect(() => {
    document.title = `צ׳ק ליסט סגירה – ${branch.name}`;
  }, [branch.name]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setMissing(null);
    fetchChecklist(branchId)
      .then((data) => {
        if (cancelled) return;
        const dateIsrael = data.dateIsrael || israelDateString();
        const nextDraft = pruneDraftToChecklist(loadDraft(dateIsrael, branchId), data.sections);
        setSections(data.sections);
        setDraft(nextDraft);
        saveDraft(nextDraft, branchId);
        const firstIncomplete = data.sections.find((section) => !isSectionComplete(section, nextDraft));
        if (firstIncomplete) {
          setOpenSections({ [firstIncomplete.id]: true });
        } else if (data.sections[0]) {
          setOpenSections({ [data.sections[0].id]: true });
        } else {
          setOpenSections({});
        }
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
  }, [branchId]);

  const allTasks = useMemo(() => sections.flatMap((section) => section.tasks), [sections]);
  const checkedCount = allTasks.filter((task) => draft.checked[String(task.id)]).length;
  const requiredPhotoTasks = allTasks.filter((task) => task.requiresPhoto);
  const requiredPhotoDone = requiredPhotoTasks.filter(
    (task) => (draft.photos[String(task.id)] || []).length > 0,
  ).length;

  function updateDraft(updater) {
    setDraft((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      saveDraft(next, branchId);
      return next;
    });
  }

  function switchBranch(nextBranchId) {
    if (!nextBranchId || nextBranchId === branchId) return;
    navigate(branchChecklistPath(nextBranchId));
  }

  function toggleTask(taskId) {
    const key = String(taskId);
    updateDraft((current) => ({
      ...current,
      checked: { ...current.checked, [key]: !current.checked[key] },
    }));
  }

  async function handlePhotoSelected(task, file) {
    if (!file) return;
    setUploadingTaskId(task.id);
    setError('');
    try {
      const compressed = await compressImage(file);
      const uploaded = await uploadPhoto(compressed, `closing-${task.id}.jpg`);
      updateDraft((current) => {
        const key = String(task.id);
        const existing = current.photos[key] || [];
        return {
          ...current,
          photos: {
            ...current.photos,
            [key]: [...existing, { id: uploaded.id, url: uploaded.url }],
          },
        };
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingTaskId(null);
    }
  }

  async function removeTaskPhoto(taskId, photo) {
    try {
      await deletePhoto(photo.id);
    } catch {
      // Keep going even if the unused upload is already gone.
    }
    updateDraft((current) => {
      const key = String(taskId);
      return {
        ...current,
        photos: {
          ...current.photos,
          [key]: (current.photos[key] || []).filter((item) => item.id !== photo.id),
        },
      };
    });
  }

  function jumpToTask(taskId, sectionId) {
    setOpenSections((current) => ({ ...current, [sectionId]: true }));
    setMissing(null);
    requestAnimationFrame(() => {
      const node = taskRefs.current[taskId];
      if (node) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        node.classList.add('task-highlight');
        setTimeout(() => node.classList.remove('task-highlight'), 3200);
      }
    });
  }

  function jumpToNextIncomplete() {
    const nextSection = sections.find((section) => !isSectionComplete(section, draft));
    if (!nextSection) return;
    setOpenSections((current) => ({ ...current, [nextSection.id]: true }));
    const node = sectionRefs.current[nextSection.id];
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function collectMissing() {
    const missingTasks = [];
    const missingPhotos = [];
    for (const section of sections) {
      for (const task of section.tasks) {
        if (!draft.checked[String(task.id)]) {
          missingTasks.push({ ...task, sectionId: section.id, sectionTitle: section.title });
        }
        if (task.requiresPhoto && !(draft.photos[String(task.id)] || []).length) {
          missingPhotos.push({ ...task, sectionId: section.id, sectionTitle: section.title });
        }
      }
    }
    return { missingTasks, missingPhotos };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (!draft.employeeNames.trim() || !draft.shiftManager.trim()) {
      setError('יש למלא שמות עובדים ושם אחמ״ש לפני השליחה');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const gaps = collectMissing();
    if (gaps.missingTasks.length || gaps.missingPhotos.length) {
      setMissing(gaps);
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitReport({
        employeeNames: draft.employeeNames,
        shiftManager: draft.shiftManager,
        notes: draft.notes,
        branchId,
        items: allTasks.map((task) => ({
          taskId: task.id,
          checked: Boolean(draft.checked[String(task.id)]),
          photoIds: (draft.photos[String(task.id)] || []).map((photo) => photo.id),
        })),
      });
      clearDraft(branchId);
      navigate(`/success/${result.id}`, {
        state: { submittedAt: result.submittedAt, branchId, branchName: branch.name },
      });
    } catch (err) {
      if (err.payload?.missingTasks || err.payload?.missingPhotos) {
        setMissing({
          missingTasks: err.payload.missingTasks || [],
          missingPhotos: err.payload.missingPhotos || [],
        });
      } else {
        setError(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="app-shell">
        <p className="loading-state">טוען את צ׳קליסט הסגירה…</p>
      </main>
    );
  }

  const firstMissing = missing?.missingTasks[0] || missing?.missingPhotos[0];

  return (
    <div className="app-shell">
      <header className="sticky-progress">
        <div className="brand-row">
          <div>
            <p className="eyebrow">{branch.eyebrow}</p>
            <h1>צ׳ק ליסט סגירה</h1>
            {lockedBranch ? <p className="branch-header">{branch.name}</p> : null}
          </div>
          <Link className="text-link" to="/manage">
            ניהול ודוחות
          </Link>
        </div>
        <BranchSwitcher branchId={branchId} onChange={switchBranch} />
        <div className="progress-pills">
          <div className="pill">
            <strong dir="ltr">
              {checkedCount} / {allTasks.length}
            </strong>
            <span>משימות</span>
          </div>
          <div className="pill">
            <strong dir="ltr">
              {requiredPhotoDone} / {requiredPhotoTasks.length}
            </strong>
            <span>תמונות נדרשות</span>
          </div>
        </div>
        <div className="progress-row">
          <div className="progress-track" aria-hidden="true">
            <div
              className="progress-fill"
              style={{ width: `${allTasks.length ? (checkedCount / allTasks.length) * 100 : 0}%` }}
            />
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={jumpToNextIncomplete}>
            לתחנה הבאה שחסרה
          </button>
        </div>
      </header>

      <form className="checklist-form" onSubmit={handleSubmit}>
        <section className="card shift-card">
          <h2>פרטי משמרת</h2>
          <p className="date-line">{formatIsraelLongDate()}</p>
          <label>
            שמות עובדים
            <input
              value={draft.employeeNames}
              onChange={(event) => updateDraft({ ...draft, employeeNames: event.target.value })}
              placeholder="לדוגמה: נועה ויואב"
              autoComplete="name"
            />
          </label>
          <label>
            אחמ״ש
            <input
              value={draft.shiftManager}
              onChange={(event) => updateDraft({ ...draft, shiftManager: event.target.value })}
              placeholder="שם האחמ״ש במשמרת"
            />
          </label>
        </section>

        {error ? <div className="banner banner-error">{error}</div> : null}

        {sections.map((section, index) => {
          const complete = isSectionComplete(section, draft);
          const sectionChecked = section.tasks.filter((task) => draft.checked[String(task.id)]).length;
          const open = Boolean(openSections[section.id]);
          return (
            <section
              key={section.id}
              className={`card station-card ${complete ? 'is-complete' : ''}`}
              ref={(node) => {
                sectionRefs.current[section.id] = node;
              }}
            >
              <button
                type="button"
                className="station-toggle"
                onClick={() =>
                  setOpenSections((current) => ({ ...current, [section.id]: !current[section.id] }))
                }
              >
                <span className="station-index">{index + 1}</span>
                <span className="station-title">{section.title}</span>
                <span className={`badge ${complete ? 'badge-done' : ''}`}>
                  {sectionChecked}/{section.tasks.length}
                </span>
              </button>

              {open ? (
                <div className="station-body">
                  {section.tasks.map((task) => {
                    const photos = draft.photos[String(task.id)] || [];
                    const checked = Boolean(draft.checked[String(task.id)]);
                    return (
                      <article
                        key={task.id}
                        className={`task-row ${checked ? 'is-checked' : ''}`}
                        ref={(node) => {
                          taskRefs.current[task.id] = node;
                        }}
                      >
                        <label className="task-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTask(task.id)}
                          />
                          <span className="checkmark" aria-hidden="true" />
                          <span className="task-title">{task.title}</span>
                        </label>

                        {task.requiresPhoto ? (
                          <>
                            <span className="photo-required">נדרשת תמונה</span>

                            <div className="photo-actions">
                              <label className="btn btn-camera">
                                {uploadingTaskId === task.id
                                  ? 'מעלה תמונה…'
                                  : photos.length
                                    ? 'צילום מחדש'
                                    : 'צילום תמונה'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  hidden
                                  disabled={uploadingTaskId === task.id}
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    event.target.value = '';
                                    handlePhotoSelected(task, file);
                                  }}
                                />
                              </label>
                            </div>

                            {photos.length ? (
                              <div className="thumb-row">
                                {photos.map((photo) => (
                                  <div key={photo.id} className="thumb">
                                    <button
                                      type="button"
                                      className="thumb-open"
                                      onClick={() =>
                                        setLightbox({
                                          url: photo.url,
                                          taskTitle: task.title,
                                          sectionTitle: section.title,
                                        })
                                      }
                                    >
                                      <img src={photo.url} alt={`תמונה עבור ${task.title}`} />
                                    </button>
                                    <button
                                      type="button"
                                      className="thumb-remove"
                                      onClick={() => removeTaskPhoto(task.id, photo)}
                                    >
                                      הסרה
                                    </button>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              ) : null}
            </section>
          );
        })}

        <section className="card">
          <label>
            הערות וחוסרים למשמרת בוקר
            <textarea
              rows="4"
              value={draft.notes}
              onChange={(event) => updateDraft({ ...draft, notes: event.target.value })}
              placeholder="חוסרים, תקלות או דגשים למשמרת הבוקר"
            />
          </label>
        </section>

        {missing ? (
          <section className="card missing-card">
            <h2>עדיין אי אפשר לשלוח</h2>
            {missing.missingTasks.length ? (
              <div>
                <h3>משימות שלא סומנו ({missing.missingTasks.length})</h3>
                <ul>
                  {missing.missingTasks.map((task) => (
                    <li key={`task-${task.id}`}>
                      {task.sectionTitle}: {task.title}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {missing.missingPhotos.length ? (
              <div>
                <h3>תמונות חסרות ({missing.missingPhotos.length})</h3>
                <ul>
                  {missing.missingPhotos.map((task) => (
                    <li key={`photo-${task.id}`}>
                      {task.sectionTitle}: {task.title}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {firstMissing ? (
              <button
                type="button"
                className="btn btn-gold"
                onClick={() => {
                  const section =
                    sections.find((item) => item.id === firstMissing.sectionId) ||
                    sections.find((item) => item.tasks.some((task) => task.id === firstMissing.id));
                  jumpToTask(firstMissing.id, section?.id);
                }}
              >
                מעבר לפריט החסר הראשון
              </button>
            ) : null}
          </section>
        ) : null}

        <button type="submit" className="btn btn-gold btn-submit" disabled={submitting}>
          {submitting ? 'שולח סגירה…' : 'שליחת צ׳קליסט סגירה'}
        </button>
      </form>

      <Lightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}

function isSectionComplete(section, draft) {
  return section.tasks.every((task) => {
    const checked = Boolean(draft.checked[String(task.id)]);
    const hasPhoto = (draft.photos[String(task.id)] || []).length > 0;
    return checked && (!task.requiresPhoto || hasPhoto);
  });
}
