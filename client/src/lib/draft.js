const DRAFT_KEY = 'golda-piano-closing-draft-v1';

export function emptyDraft(dateIsrael) {
  return {
    dateIsrael,
    employeeNames: '',
    shiftManager: '',
    notes: '',
    checked: {},
    photos: {},
    updatedAt: new Date().toISOString(),
  };
}

export function loadDraft(dateIsrael) {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return emptyDraft(dateIsrael);
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.dateIsrael !== dateIsrael) return emptyDraft(dateIsrael);
    return {
      ...emptyDraft(dateIsrael),
      ...parsed,
      checked: parsed.checked || {},
      photos: parsed.photos || {},
    };
  } catch {
    return emptyDraft(dateIsrael);
  }
}

export function saveDraft(draft) {
  const next = { ...draft, updatedAt: new Date().toISOString() };
  localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
  return next;
}

export function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
}

export function pruneDraftToChecklist(draft, sections) {
  const validIds = new Set(sections.flatMap((section) => section.tasks.map((task) => String(task.id))));
  const checked = {};
  const photos = {};
  for (const [taskId, value] of Object.entries(draft.checked || {})) {
    if (validIds.has(taskId)) checked[taskId] = Boolean(value);
  }
  for (const [taskId, value] of Object.entries(draft.photos || {})) {
    if (validIds.has(taskId) && Array.isArray(value)) photos[taskId] = value;
  }
  return { ...draft, checked, photos };
}
