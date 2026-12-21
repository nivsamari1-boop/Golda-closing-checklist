import { DEFAULT_BRANCH_ID } from './branches.js';

const DRAFT_KEY_PREFIX = 'golda-closing-draft-v1';
const LEGACY_PIANO_DRAFT_KEY = 'golda-piano-closing-draft-v1';

function draftKey(branchId = DEFAULT_BRANCH_ID) {
  return `${DRAFT_KEY_PREFIX}:${branchId || DEFAULT_BRANCH_ID}`;
}

export function emptyDraft(dateIsrael, branchId = DEFAULT_BRANCH_ID) {
  return {
    dateIsrael,
    branchId: branchId || DEFAULT_BRANCH_ID,
    employeeNames: '',
    shiftManager: '',
    notes: '',
    checked: {},
    photos: {},
    updatedAt: new Date().toISOString(),
  };
}

function parseDraft(raw, dateIsrael, branchId) {
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || parsed.dateIsrael !== dateIsrael) return emptyDraft(dateIsrael, branchId);
  return {
    ...emptyDraft(dateIsrael, branchId),
    ...parsed,
    branchId,
    checked: parsed.checked || {},
    photos: parsed.photos || {},
  };
}

export function loadDraft(dateIsrael, branchId = DEFAULT_BRANCH_ID) {
  const resolvedBranchId = branchId || DEFAULT_BRANCH_ID;
  try {
    const current = parseDraft(localStorage.getItem(draftKey(resolvedBranchId)), dateIsrael, resolvedBranchId);
    if (current) return current;

    if (resolvedBranchId === DEFAULT_BRANCH_ID) {
      const legacy = parseDraft(localStorage.getItem(LEGACY_PIANO_DRAFT_KEY), dateIsrael, resolvedBranchId);
      if (legacy) {
        saveDraft(legacy, resolvedBranchId);
        localStorage.removeItem(LEGACY_PIANO_DRAFT_KEY);
        return legacy;
      }
    }

    return emptyDraft(dateIsrael, resolvedBranchId);
  } catch {
    return emptyDraft(dateIsrael, resolvedBranchId);
  }
}

export function saveDraft(draft, branchId = draft?.branchId || DEFAULT_BRANCH_ID) {
  const resolvedBranchId = branchId || DEFAULT_BRANCH_ID;
  const next = { ...draft, branchId: resolvedBranchId, updatedAt: new Date().toISOString() };
  localStorage.setItem(draftKey(resolvedBranchId), JSON.stringify(next));
  return next;
}

export function clearDraft(branchId = DEFAULT_BRANCH_ID) {
  const resolvedBranchId = branchId || DEFAULT_BRANCH_ID;
  localStorage.removeItem(draftKey(resolvedBranchId));
  if (resolvedBranchId === DEFAULT_BRANCH_ID) {
    localStorage.removeItem(LEGACY_PIANO_DRAFT_KEY);
  }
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
