export type DraftSelection = {
  selectedFacts: string[];
  excludedDefenses?: string[];
  excludedRequests?: string[];
  review: string | null;
  email: boolean;
};
const memory = new Map<string, string>();
const writes = new Map<string, Promise<boolean>>();
export const pendingKey = (key: string) => 'pending:' + key;

export function pendingSelection(key: string): DraftSelection | null {
  let raw = memory.get(key);
  try { raw ??= localStorage.getItem(pendingKey(key)) ?? undefined; } catch { /* tab fallback */ }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data?.selectedFacts) && data.selectedFacts.every((x: unknown) => typeof x === 'string') ? data : null;
  } catch { return null; }
}

export function stageSelection(key: string, data: DraftSelection) {
  const raw = JSON.stringify(data);
  try {
    localStorage.setItem(pendingKey(key), raw);
    memory.delete(key);
    return true;
  } catch {
    memory.set(key, raw);
    return false;
  }
}

export function forgetSelection(key: string) {
  memory.delete(key);
  try { localStorage.removeItem(pendingKey(key)); } catch { /* tab fallback */ }
}

export function forgetAllSelections() {
  memory.clear();
}

// A slow acknowledgement must never erase a newer local selection.
export async function drainSelection(key: string, save: (draft: DraftSelection) => Promise<void>): Promise<boolean> {
  const current = writes.get(key);
  if (current) return current;
  const send = async () => {
    for (let data = pendingSelection(key); data; data = pendingSelection(key)) {
      try { await save(data); } catch { return false; }
      if (JSON.stringify(pendingSelection(key)) === JSON.stringify(data)) {
        forgetSelection(key);
        return true;
      }
    }
    return true;
  };
  const request = send().finally(() => writes.delete(key));
  writes.set(key, request);
  return request;
}
