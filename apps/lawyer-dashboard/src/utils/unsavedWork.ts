import { sileo } from 'sileo';

export type UnsavedWork = {
  isDirty: () => boolean;
  /** Sends the latest edits. Leave it out for forms that only the lawyer can submit. */
  save?: () => Promise<unknown>;
  /** Survives a refresh and is sent later, so only signing out has to wait for it. */
  durable?: boolean;
  /** Tells the lawyer what happens to this work if they leave. */
  leaveMessage?: string;
};

const open = new Set<UnsavedWork>();
// Saves that continue after their screen closed.
const finishing = new Set<Promise<unknown>>();

let unloadAllowed = false;

/** For reloads that follow a finished sign-out or a session change, where nothing is left to protect. */
export function allowUnload() {
  unloadAllowed = true;
}

const blocking = () => [...open].filter(work => !work.durable && work.isDirty());

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (unloadAllowed || (!blocking().length && !finishing.size)) return;
  event.preventDefault();
  event.returnValue = '';
}

function syncWarning() {
  // The listener disables the browser's back-forward cache, so keep it only while it is needed.
  if (open.size || finishing.size) window.addEventListener('beforeunload', warnBeforeUnload);
  else window.removeEventListener('beforeunload', warnBeforeUnload);
}

export function registerUnsavedWork(work: UnsavedWork) {
  open.add(work);
  syncWarning();
  return () => {
    open.delete(work);
    syncWarning();
  };
}

export function finishInBackground(save: Promise<unknown>) {
  const tracked = save.catch(() => undefined).finally(() => {
    finishing.delete(tracked);
    syncWarning();
  });
  finishing.add(tracked);
  syncWarning();
}

export const hasUnsavedWork = () => blocking().length > 0;
export const unsavedWorkMessage = () => blocking().find(work => work.leaveMessage)?.leaveMessage;

/** Resolves to true once nothing would be lost, or false when the lawyer has to decide. */
export async function saveUnsavedWork({ signingOut = false, timeout = 8000 } = {}): Promise<boolean> {
  const pending = () => [...open].filter(work => (signingOut || !work.durable) && work.isDirty());
  const work = pending();
  const saves = work.flatMap(item => item.save ? [item.save().catch(() => undefined)] : []);
  if (signingOut) saves.push(...finishing);
  if (saves.length) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let toast: string | undefined;
    const notice = setTimeout(() => { toast = sileo.show({ type: 'loading', title: 'جارٍ حفظ التعديلات…' }); }, 400);
    await Promise.race([
      Promise.all(saves),
      new Promise(resolve => { timer = setTimeout(resolve, timeout); }),
    ]);
    clearTimeout(timer);
    clearTimeout(notice);
    if (toast) sileo.dismiss(toast);
  }
  return !pending().length && !(signingOut && finishing.size);
}
