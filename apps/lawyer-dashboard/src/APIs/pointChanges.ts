export const pointEvent = 'mohamy:point-change';
export function notifyPointChange() {
  window.dispatchEvent(new Event(pointEvent));
  try { localStorage.setItem(pointEvent, String(Date.now())); } catch { /* Local refresh still works. */ }
}
