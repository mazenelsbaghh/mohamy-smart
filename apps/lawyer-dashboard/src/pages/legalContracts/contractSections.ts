type SectionKind = 'marker' | 'clause' | 'text';

type SectionRange = {
  title: string;
  kind: SectionKind;
  heading?: string;
  bodyStart: number;
  bodyEnd: number;
};

export type ContractSection = SectionRange & { lines: string[] };

const markerPattern = /^===\s*(.+?)\s*===$/;
const internalMarkers = new Set(['عنوان العقد', 'افتتاحية وأطراف', 'البند التمهيدي', 'بنود العقد', 'التوقيعات']);
const lineEndingPattern = /\r\n|\n|\r/;

export function isClauseHeading(value: string) {
  return /^(?:البند\s+(?:التمهيدي|الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الحادي عشر|الثاني عشر|الثالث عشر|الرابع عشر|الخامس عشر|السادس عشر|السابع عشر|الثامن عشر|التاسع عشر|العشرون|الحادي والعشرون|الثاني والعشرون|الثالث والعشرون|الرابع والعشرون|الخامس والعشرون))$/.test(value.trim());
}

export function isSectionHeading(value: string) {
  return markerPattern.test(value.trim()) || isClauseHeading(value);
}

export function parseContractSections(content: string): ContractSection[] {
  const ranges: SectionRange[] = [];
  let current: SectionRange | undefined;

  for (const match of content.matchAll(/([^\r\n]*)(?:\r\n|\n|\r|$)/g)) {
    const [raw, line] = match;
    if (!raw) continue;
    const trimmed = line.trim();
    const marker = trimmed.match(markerPattern);
    if (marker || isClauseHeading(trimmed)) {
      const bodyStart = match.index + raw.length;
      current = {
        title: marker ? marker[1].replace(/_/g, ' ').trim() : trimmed,
        kind: marker ? 'marker' : 'clause',
        heading: line,
        bodyStart,
        bodyEnd: bodyStart,
      };
      ranges.push(current);
      continue;
    }
    if (!current) {
      current = { title: 'العقد', kind: 'text', bodyStart: 0, bodyEnd: 0 };
      ranges.push(current);
    }
    if (trimmed) current.bodyEnd = match.index + line.length;
  }

  return ranges.map(section => {
    const body = content.slice(section.bodyStart, section.bodyEnd);
    return { ...section, lines: body ? body.split(lineEndingPattern) : [] };
  });
}

export function isReviewSection(section: ContractSection) {
  if (section.lines.length || section.kind === 'clause') return true;
  return section.kind === 'marker' && !internalMarkers.has(section.title);
}

export function findMatchingContractSection(
  originalSections: readonly ContractSection[],
  originalIndex: number,
  latestSections: readonly ContractSection[],
) {
  const original = originalSections[originalIndex];
  if (!original) return -1;

  const heading = original.heading?.trim();
  if (!heading && originalSections.length !== latestSections.length) return -1;
  const sameHeading = (section: ContractSection) => section.heading?.trim() === heading;
  const originalMatches = originalSections.filter(sameHeading);
  const latestMatches = latestSections.filter(sameHeading);
  if (originalMatches.length === 1 && latestMatches.length === 1) {
    return latestSections.indexOf(latestMatches[0]);
  }

  const originalText = original.lines.join('\n');
  if (!heading || !originalText.trim()) return -1;
  const sameText = (section: ContractSection) => section.lines.join('\n') === originalText;
  if (originalMatches.filter(sameText).length !== 1) return -1;
  const matchingText = latestMatches.filter(sameText);
  return matchingText.length === 1 ? latestSections.indexOf(matchingText[0]) : -1;
}

export function hasPrintedHeading(section: ContractSection) {
  return section.kind === 'clause' || (section.kind === 'marker' && (
    !internalMarkers.has(section.title) || (section.title === 'البند التمهيدي' && section.lines.length > 0)
  ));
}

export function replaceClauseBody(content: string, section: ContractSection, text: string) {
  const { kind, bodyStart, bodyEnd } = section;
  const before = content.slice(0, bodyStart);
  const after = content.slice(bodyEnd);
  const newline = content.slice(bodyStart, bodyEnd).match(lineEndingPattern)?.[0]
    ?? after.match(/^(?:\r\n|\n|\r)/)?.[0]
    ?? content.match(lineEndingPattern)?.[0]
    ?? '\n';
  const startSeparator = kind !== 'text' && !/[\r\n]$/.test(before) ? newline : '';
  const endSeparator = after && !/^[\r\n]/.test(after) ? newline : '';
  return before + startSeparator + text.replace(/\r\n|\n|\r/g, newline) + endSeparator + after;
}
