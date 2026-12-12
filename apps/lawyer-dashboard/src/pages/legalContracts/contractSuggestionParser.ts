const textFields = [
 'assetDescription', 'paymentTerms', 'deliveryTerms', 'guarantees',
 'terminationTerms', 'jurisdiction', 'customClauses', 'clientObligations',
] as const;

export type GeneratedContractSuggestions = Partial<Record<typeof textFields[number], string>> & {
 partyObligations?: string[];
};

const readText = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const readObligations = (value: unknown) => Array.isArray(value)
 ? value.map(readText).filter(Boolean).join('\n')
 : readText(value);

function normalizeSuggestions(value: unknown): GeneratedContractSuggestions | null {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
 const source = value as Record<string, unknown>;
 const suggestions: GeneratedContractSuggestions = {};

 for (const field of textFields) {
  const text = field === 'clientObligations' ? readObligations(source[field]) : readText(source[field]);
  if (text) suggestions[field] = text;
 }
 if (Array.isArray(source.partyObligations)) {
  const byParty = source.partyObligations.map(readObligations);
  // Blank entries keep the remaining suggestions assigned to their original parties.
  if (byParty.some(Boolean)) suggestions.partyObligations = byParty;
 }
 return Object.keys(suggestions).length ? suggestions : null;
}

const stripJsonCodeFence = (value: string) => value
 .trim()
 .replace(/^```(?:json)?\s*/i, '')
 .replace(/\s*```$/i, '')
 .trim();

const extractBalancedJsonObject = (value: string) => {
 const text = stripJsonCodeFence(value);
 const start = text.indexOf('{');
 if (start === -1) return text;

 let depth = 0;
 let inString = false;
 let escaped = false;

 for (let i = start; i < text.length; i += 1) {
 const char = text[i];

 if (inString) {
 if (escaped) {
 escaped = false;
 } else if (char === '\\') {
 escaped = true;
 } else if (char === '"') {
 inString = false;
 }
 continue;
 }

 if (char === '"') {
 inString = true;
 continue;
 }
 if (char === '{') depth += 1;
 if (char === '}') {
 depth -= 1;
 if (depth === 0) return text.slice(start, i + 1);
 }
 }

 return text.slice(start);
};

const escapeRawNewlinesInJsonStrings = (value: string) => {
 let output = '';
 let inString = false;
 let escaped = false;

 for (const char of value.replace(/\r\n|\r/g, '\n')) {
 if (inString) {
 if (escaped) {
 output += char;
 escaped = false;
 continue;
 }
 if (char === '\\') {
 output += char;
 escaped = true;
 continue;
 }
 if (char === '"') {
 output += char;
 inString = false;
 continue;
 }
 if (char === '\n') {
 output += '\\n';
 continue;
 }
 output += char;
 continue;
 }

 output += char;
 if (char === '"') inString = true;
 }

 return output;
};

export const parseGeneratedContractSuggestions = (raw: string): GeneratedContractSuggestions | null => {
 const original = extractBalancedJsonObject(raw);
 const repaired = extractBalancedJsonObject(raw.replace(/[\u201C\u201D]/g, '"'))
 .replace(/,\s*([}\]])/g, '$1');

 const attempts = [
 original,
 repaired,
 escapeRawNewlinesInJsonStrings(repaired),
 ];

 for (const attempt of attempts) {
 try {
 return normalizeSuggestions(JSON.parse(attempt));
 } catch {
 // Try the next repair strategy.
 }
 }

 return null;
};
