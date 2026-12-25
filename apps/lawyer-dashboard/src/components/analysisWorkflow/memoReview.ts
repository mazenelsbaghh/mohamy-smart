import { sanitizeHtml } from '@mohamy/shared-utils';
import type { Patch } from './reviewState';

// Keep a mapping through inline formatting and paragraph boundaries.
export function memoSource(html: string) {
  const root = document.createElement('div');
  root.innerHTML = sanitizeHtml(html);
  const spans: { node: Text; start: number; end: number }[] = [];
  let text = '';
  function visit(node: Node) {
    if (node instanceof Text) {
      const start = text.length;
      text += node.data;
      spans.push({ node, start, end: text.length });
      return;
    }
    node.childNodes.forEach(visit);
    if (node instanceof Element && node.matches('br,p,div,h1,h2,h3,h4,h5,h6,li,tr')) text += '\n';
    if (node instanceof Element && node.matches('td,th') && node.nextElementSibling) text += ' │ ';
  }
  root.childNodes.forEach(visit);
  return { text, root, spans };
}

export function reviewedHtml(html: string, passes: Patch[][], expected: string) {
  let result = sanitizeHtml(html);
  for (const edits of passes) {
    if (!edits.length) continue;
    const { root, spans } = memoSource(result);
    let i = spans.length - 1;
    for (const edit of [...edits].reverse()) {
      while (i >= 0 && spans[i].start >= edit.end) i--;
      for (let j = i; j >= 0 && spans[j].end > edit.start; j--) {
        const { node, start, end } = spans[j];
        const from = Math.max(start, edit.start);
        node.replaceData(from - start, Math.min(end, edit.end) - from, from === edit.start ? edit.value : '');
      }
    }
    result = root.innerHTML;
  }
  // Cross-paragraph edits may also remove structural separators.
  if (memoSource(result).text !== expected) {
    const wrapper = document.createElement('div');
    wrapper.textContent = expected;
    result = wrapper.innerHTML.replaceAll('\n', '<br>');
  }
  return result;
}
