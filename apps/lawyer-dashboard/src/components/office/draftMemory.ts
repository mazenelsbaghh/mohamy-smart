import { sanitizeHtml } from '@mohamy/shared-utils';

export function draftKey(owner: string | undefined, caseId: string | undefined, run: string | number | null | undefined, name: string) {
  return owner && caseId && run != null ? 'office-draft:' + JSON.stringify([owner,caseId,run,name]) : '';
}

// Retain a recovery copy in this tab only, independent of server-side revisions.
export function storeDraft(key: string, html: string) {
  if (!key) return false;
  try { sessionStorage.setItem(key, sanitizeHtml(html)); return true; }
  catch { return false; }
}

export function readDraft(key: string) {
  if (!key) return null;
  try { return sessionStorage.getItem(key); } catch { return null; }
}

export function clearSaved(key: string, html: string) {
  if (key && readDraft(key) === sanitizeHtml(html)) {
    try { sessionStorage.removeItem(key); } catch { /* inaccessible session */ }
  }
}

export function renderDocument(html: string) {
  const safe = sanitizeHtml(html);
  if (/<(?:h[1-4]|p|ol|div|table)\b/i.test(safe)) {
    return safe.replace(/<p>(الوقائع|الطلبات(?: الختامية)?|الدفوع|الدفاع|الأسباب|الموضوع|أسباب الطعن|السند القانوني|بناء عليه)([:：]?)<\/p>/g,
      '<p class="paper-title">$1$2</p>');
  }
  return safe.replace(/^(الوقائع|الطلبات(?: الختامية)?|الدفوع|الدفاع|الأسباب|الموضوع|أسباب الطعن|السند القانوني|بناء عليه)[:：]?[ \t]*$/gm,
    '<strong class="paper-title">$&</strong>');
}

export function textLines(html: string) {
  const temp = document.createElement('div');
  temp.innerHTML = sanitizeHtml(html);
  temp.querySelectorAll('td + td, th + th, th + td, td + th').forEach(el => el.before(' │ '));
  temp.querySelectorAll('p,li,br,div,h1,h2,h3,h4,tr').forEach(el => el.after('\n'));
  return (temp.textContent ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

export function extraLines(first: string[], second: string[]) {
  const counts = new Map<string,number>();
  for (const line of second) counts.set(line, (counts.get(line) ?? 0) + 1);
  return first.filter(line => {
    const count = counts.get(line) ?? 0;
    if (!count) return true;
    counts.set(line, count - 1);
    return false;
  });
}
