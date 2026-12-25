const NUMBERED_FACT_MARKER = String.raw`(?:\d{1,3}|[٠-٩]{1,3})[ \t]*[-.)][ \t]+`;
const ORDINAL_FACT_MARKER = String.raw`(?:أولاً|أولا|ثانياً|ثانيا|ثالثاً|ثالثا|رابعاً|رابعا|خامساً|خامسا|سادساً|سادسا|سابعاً|سابعا|ثامناً|ثامنا|تاسعاً|تاسعا|عاشراً|عاشرا)\s*[:：-]\s*`;
const BULLET_FACT_MARKER = String.raw`[-•*]\s+`;
export const FACT_CLARIFICATIONS_LABEL = 'توضيحات إضافية من المحامي:';

const INLINE_FACT_MARKER = new RegExp(`(?<!رقم)[ \\t]+(?=${NUMBERED_FACT_MARKER}|${ORDINAL_FACT_MARKER})`, 'gu');
const LINE_FACT_MARKER = new RegExp(`(?=(?:^|\\n)\\s*(?:${NUMBERED_FACT_MARKER}|${ORDINAL_FACT_MARKER}|${BULLET_FACT_MARKER}))`, 'gu');
const CONTINUATION_FRAGMENT = /^(?:[،؛,.]|(?:\d+|[٠-٩]+)(?:[.,٫]\d+|[٫][٠-٩]+)?\s*(?:متر|متراً|مترًا|سهم|قيراط|فدان|سم)|(?:و)?(?:الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)|(?:و)?(?:ذلك|كما|حيث|إذ|ثم|بذلك|والذي|والتي|وذلك))/u;

const normalizeFactText = (text: string) => text
 .replace(/\r\n?/g, '\n')
 .replace(/[ \t]+/g, ' ')
 .trim();

const collapseFactWhitespace = (text: string) => text
 .replace(/[ \t]*\n[ \t]*/g, ' ')
 .replace(/\s+/g, ' ')
 .trim();

const splitExplicitFacts = (paragraph: string) => {
 const clarificationStart = paragraph.indexOf(FACT_CLARIFICATIONS_LABEL);
 const factText = clarificationStart < 0 ? paragraph : paragraph.slice(0, clarificationStart);
 const facts = factText.replace(INLINE_FACT_MARKER, '\n')
 .split(LINE_FACT_MARKER)
 .map((item) => item.trim())
 .filter(Boolean);

 if (clarificationStart >= 0) {
  const clarification = paragraph.slice(clarificationStart);
  const lastFact = facts.pop();
  facts.push(lastFact ? `${lastFact} ${clarification}` : clarification);
 }

 return facts;
};

const mergeContinuationFragments = (items: string[]) => items.reduce<string[]>((acc, item) => {
 if (acc.length > 0 && CONTINUATION_FRAGMENT.test(item)) {
  acc[acc.length - 1] = `${acc[acc.length - 1]} ${item}`;
  return acc;
 }

 acc.push(item);
 return acc;
}, []);

export const parseCaseFacts = (facts: string | undefined): string[] => {
 if (!facts) return [];

 const normalized = normalizeFactText(facts);
 if (!normalized) return [];

 const candidates = normalized
 .split(/\n\s*\n+/)
 .flatMap(splitExplicitFacts);

 return mergeContinuationFragments(candidates)
 .map(collapseFactWhitespace)
 .filter(Boolean);
};

export const buildAnalysisInput = <TExtra extends Record<string, unknown>>(
 caseId: string,
 selectedFacts: string[],
 extra?: TExtra,
) => JSON.stringify({
 caseId,
 facts: selectedFacts.join('\n\n'),
 selectedFacts,
 ...(extra ?? {}),
});
