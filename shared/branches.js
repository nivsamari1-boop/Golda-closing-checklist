export const DEFAULT_BRANCH_ID = 'piano';

export const BRANCHES = {
  piano: {
    id: 'piano',
    name: 'גולדה פיאנו נתניה',
    shortName: 'פיאנו',
    eyebrow: 'גולדה פיאנו · נתניה',
    path: '/piano',
  },
  haari: {
    id: 'haari',
    name: 'גולדה הארי נתניה',
    shortName: 'הארי',
    eyebrow: 'גולדה הארי · נתניה',
    path: '/haari',
  },
};

export const BRANCH_LIST = [BRANCHES.piano, BRANCHES.haari];

export function isKnownBranchId(value) {
  return Object.prototype.hasOwnProperty.call(BRANCHES, String(value ?? ''));
}

export function resolveBranchId(value, fallback = DEFAULT_BRANCH_ID) {
  const id = String(value ?? '').trim();
  if (!id) return fallback;
  return isKnownBranchId(id) ? id : null;
}

export function getBranch(branchId) {
  const id = resolveBranchId(branchId);
  return id ? BRANCHES[id] : null;
}

export function branchChecklistPath(branchId) {
  return getBranch(branchId)?.path || '/';
}
