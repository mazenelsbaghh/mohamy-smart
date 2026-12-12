import type { TLawsuitLegalBasis } from '../../shared/workflowTypes';

const asRecord = (value: unknown): Record<string, unknown> =>
 value && typeof value ==='object' ? value as Record<string, unknown> : {};

const asArray = (value: unknown): Record<string, unknown>[] =>
 Array.isArray(value) ? value.filter((item): item is Record<string, unknown> =>
   item !== null && typeof item === 'object' && !Array.isArray(item)) : [];

const asString = (value: unknown): string =>
 typeof value ==='string' ? value : value == null ? '' : String(value);

export function normalizeLawsuitLegalBasis(value: unknown, caseId: string): TLawsuitLegalBasis | null {
 const raw = asRecord(value);
 if (Object.keys(raw).length === 0) return null;

 const legalTexts = asArray(raw.legalTexts ?? raw.legal_texts ?? raw.LegalTexts).map((text, index) => ({
 id: asString(text.id ?? text.Id) || String(index + 1),
 lawName: asString(text.lawName ?? text.law_name ?? text.LawName),
 articleNumber: asString(text.articleNumber ?? text.article_number ?? text.ArticleNumber),
 articleText: asString(text.articleText ?? text.article_text ?? text.ArticleText),
 applicationNotes: asString(text.applicationNotes ?? text.application_notes ?? text.ApplicationNotes),
 })).filter(text => [text.lawName, text.articleNumber, text.articleText, text.applicationNotes].some(value => value.trim()));

 const cassationRulings = asArray(raw.cassationRulings ?? raw.cassation_rulings ?? raw.CassationRulings).map((ruling, index) => ({
 id: asString(ruling.id ?? ruling.Id) || String(index + 1),
 court: asString(ruling.court ?? ruling.Court),
 appealNumber: asString(ruling.appealNumber ?? ruling.appeal_number ?? ruling.AppealNumber),
 judicialYear: asString(ruling.judicialYear ?? ruling.judicial_year ?? ruling.JudicialYear),
 sessionDate: asString(ruling.sessionDate ?? ruling.session_date ?? ruling.SessionDate),
 rulingText: asString(ruling.rulingText ?? ruling.ruling_text ?? ruling.RulingText),
 applicationNotes: asString(ruling.applicationNotes ?? ruling.application_notes ?? ruling.ApplicationNotes),
 })).filter(ruling => [ruling.court, ruling.appealNumber, ruling.judicialYear, ruling.sessionDate, ruling.rulingText,
   ruling.applicationNotes].some(value => value.trim()));

 return {
 caseId: asString(raw.caseId ?? raw.CaseId) || caseId,
 legalTexts,
 cassationRulings,
 };
}
