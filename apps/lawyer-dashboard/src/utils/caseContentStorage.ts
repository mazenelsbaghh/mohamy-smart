/**
 * The one list of browser-storage keys that hold client legal data.
 *
 * New features must build their key with `caseContentKey`, which is covered automatically.
 * Personal settings (theme, saved templates and signature, pins, reminders) are not case content.
 */
const contentPrefix = 'office-content:';

export const caseContentKey = (name: string, userId: string, scope?: string | number) =>
  contentPrefix + name + ':' + userId + (scope == null ? '' : ':' + scope);

const caseContentKeys = [
  contentPrefix,
  'mohamy_ocr_session',
  'mohamy_clarify_facts_',
  'pending:',
  'defense-memo:snapshots:',
  'mohamy.defense-memo.exclusions.',
  'office-draft:',
  'office:chat-draft:',
  'stage-edit:',
  'contract-edit:',
  'reading:',
  'lawyer:recent-workflow:',
  'lawyer:last-contract:',
];
// Workflow facts start with the user id: "<user>:<workflow>_selected_facts_<case>".
const workflowFacts = /^[^:]*:[\w-]+_(?:selected|known)_facts_/;
const ownerKey = 'office.content-owner';

export const isCaseContentKey = (key: string) =>
  caseContentKeys.some(prefix => key.startsWith(prefix)) || workflowFacts.test(key);

// Either storage can be unavailable or hold a different owner, so each one is handled on its own.
function eachStorage(action: (storage: Storage) => void) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try { action(window[name]); } catch { /* This storage is unavailable. */ }
  }
}

function removeContent(storage: Storage, keep: (key: string) => boolean = () => false) {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  for (const key of keys) if (key && isCaseContentKey(key) && !keep(key)) storage.removeItem(key);
}

/** Explicit sign-out: nothing about the office's clients stays on this device. */
export function clearCaseContent() {
  eachStorage(storage => {
    removeContent(storage);
    storage.removeItem(ownerKey);
  });
}

/** Every confirmed sign-in: the same lawyer keeps their drafts, anyone else starts clean. */
export function claimCaseContent(userId: string) {
  eachStorage(storage => {
    if (storage.getItem(ownerKey) === userId) return;
    removeContent(storage, key => key.includes(userId));
    storage.setItem(ownerKey, userId);
  });
}
