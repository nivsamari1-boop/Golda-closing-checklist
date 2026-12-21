import { BRANCH_LIST } from '../lib/branches.js';

export default function BranchSwitcher({ branchId, onChange }) {
  return (
    <div className="branch-switcher" role="tablist" aria-label="בחירת סניף">
      {BRANCH_LIST.map((branch) => {
        const selected = branch.id === branchId;
        return (
          <button
            key={branch.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={`branch-switch ${selected ? 'active' : ''}`}
            onClick={() => onChange(branch.id)}
          >
            {branch.shortName}
          </button>
        );
      })}
    </div>
  );
}
