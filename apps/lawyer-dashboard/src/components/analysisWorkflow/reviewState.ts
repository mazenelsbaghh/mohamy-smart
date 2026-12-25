import { createContext, useContext } from 'react';
import type { useServerWorkflow } from '../../hooks/useServerWorkflow';

export type Server = ReturnType<typeof useServerWorkflow>;
export const ReviewContext = createContext<Server | null>(null);
export const useReviewLock = () => {
  const server = useContext(ReviewContext);
  return !!server && (server.loading || server.error || server.active || server.run?.state === 'Review' ||
    (!!server.run?.report && server.run.state !== 'Completed'));
};

export type Patch = { start: number; end: number; value: string };

export function replaceRanges(text: string, edits: Patch[]) {
  let offset = 0;
  const parts = edits.map(({ start, end, value }) => {
    const prefix = text.slice(offset, start);
    offset = end;
    return prefix + value;
  });
  return parts.join('') + text.slice(offset);
}

export function fieldEdits(text: string): Patch[] {
  const pattern = /المادة[ \t]+المادة|(الموافق[ \t.]*\/[ \t.]*\/[ \t]*)[٠-٩0-9]{4}م?|لم\s+ي[َُِّْ]*ح[َُِّْ]*د[َُِّْ]*د\s+في\s+(?:الملف|الأوراق|الوقائع|المستندات)/g;
  return Array.from(text.matchAll(pattern), match => ({
    start: match.index!, end: match.index! + match[0].length,
    value: match[1] ? match[1] + '........' : match[0].startsWith('المادة') ? 'المادة' : '........................',
  }));

}

export function cleanFields(text: string) {
  return replaceRanges(text, fieldEdits(text));
}

// All offsets refer to the unmodified source. A replacement must never become another match.
export function planReview(text: string, server: Server | null, ignored: number[] = []) {
  const row = server?.run;
  const matches: (Patch & { finding: number })[] = [];
  const missing: number[] = [];
  const conflicts = new Set<number>();
  const repeated = new Map<number, number>();
  row?.report?.findings.forEach(({quote}, finding) => {
    const answer = row.decisions?.[finding];
    if (!answer || ignored.includes(finding) || !['omit','replace'].includes(answer.action)) return;
    const value = answer.action === 'omit' ? '' : answer.value ?? '';
    let count = 0;
    if (quote.trim() && (answer.action === 'omit' || value.trim())) {
      for (let start = text.indexOf(quote); start >= 0; start = text.indexOf(quote, start + 1)) {
        matches.push({ start, end: start + quote.length, value, finding });
        count++;
      }
    }
    if (!count) missing.push(finding);
    if (count > 1) repeated.set(finding, count);
  });
  matches.sort((a,b) => a.start - b.start || b.end - a.end);
  let previous: typeof matches[number] | undefined;
  for (const match of matches) {
    if (previous && previous.end > match.start) {
      conflicts.add(previous.finding);
      conflicts.add(match.finding);
    }
    if (!previous || match.end > previous.end) previous = match;
  }
  const edits = matches.filter(m => !conflicts.has(m.finding));
  return { text: replaceRanges(text, edits), edits, missing, conflicts, repeated };
}

export function applyReview(text: string, server: Server | null) {
  return planReview(text, server).text;
}
