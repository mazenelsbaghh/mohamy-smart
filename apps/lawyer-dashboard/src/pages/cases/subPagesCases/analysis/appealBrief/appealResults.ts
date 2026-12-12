import { isObject } from '@mohamy/shared-utils';
import type { TAppealJudgmentData, TAppealLegalBasis, TAppealReasoningAnalysis, TAppealRequests } from '../../../../../redux/shared/workflowTypes';

export type AppealResultItem = { text: string; details?: string };

export function firstAppealText(...fields: unknown[]): string | undefined {
  return fields.find((field): field is string => typeof field === 'string' && Boolean(field.trim()))?.trim();
}

function appealIdentifier(field: unknown): string | undefined {
  return typeof field === 'number' && Number.isFinite(field) ? String(field) : firstAppealText(field);
}

export function readAppealJudgment(judgment: TAppealJudgmentData) {
  const courtName = firstAppealText(judgment?.judgmentData?.courtName);
  const caseNumber = appealIdentifier(judgment?.judgmentData?.caseNumber);
  const caseLabel = caseNumber && `قضية رقم ${caseNumber}`;
  return {
    courtInformation: courtName ? [courtName, caseLabel].filter(Boolean).join(' - ') : firstAppealText(judgment?.courtInformation, caseLabel),
    parties: firstAppealText(judgment?.judgmentData?.parties, judgment?.parties),
    verdict: firstAppealText(judgment?.judgmentData?.pronouncementExact, judgment?.verdict),
  };
}

export function readAppealItems(payload: unknown): AppealResultItem[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((item: unknown) => {
    if (!isObject(item)) {
      const text = firstAppealText(item);
      return text ? [{ text }] : [];
    }
    const description = firstAppealText(item.description, item.details);
    const text = firstAppealText(item.title, item.flaw, item.request, item.text, description);
    const details = firstAppealText(description !== text ? description : undefined, item.relevance);
    return text ? [{ text, details: details !== text ? details : undefined }] : [];
  });
}

export function readAppealFindings(analysis: TAppealReasoningAnalysis): AppealResultItem[] {
  const proposedGrounds = readAppealItems(analysis?.potentialGroundsList);
  return proposedGrounds.length ? proposedGrounds : readAppealItems(analysis?.legalFlaws);
}

export function readAppealRequests(requests: TAppealRequests): AppealResultItem[] {
  const categorized = [requests?.proceduralRequests, requests?.substantiveRequests, requests?.urgentRequests].flatMap(readAppealItems);
  return categorized.length ? categorized : readAppealItems(requests?.requests);
}

function readAppealArticles(rawArticles: unknown): AppealResultItem[] {
  if (!Array.isArray(rawArticles)) return [];
  return rawArticles.filter(isObject).flatMap(article => {
    const law = firstAppealText(article.law);
    const number = appealIdentifier(article.articleNo);
    const details = firstAppealText(article.text);
    const text = [law, number && `المادة رقم ${number}`].filter(Boolean).join(' · ');
    return text || details ? [{ text: text || 'نص المادة', details }] : [];
  });
}

function readAppealPrinciples(rawPrinciples: unknown): AppealResultItem[] {
  if (!Array.isArray(rawPrinciples)) return [];
  return rawPrinciples.filter(isObject).flatMap(principle => {
    const caseNumber = appealIdentifier(principle.caseNo);
    const year = appealIdentifier(principle.year);
    const session = firstAppealText(principle.date);
    const details = firstAppealText(principle.text);
    if (!caseNumber && !year && !session && !details) return [];

    const text = [caseNumber ? `الطعن رقم ${caseNumber}` : 'سابق قضائي', year && `لسنة ${year}`, session && `جلسة ${session}`]
      .filter(Boolean).join(' · ');
    return [{ text, details }];
  });
}

export function readAppealSources(basis: TAppealLegalBasis) {
  const sections = Array.isArray(basis?.legalBasis) ? basis.legalBasis.filter(isObject) : [];
  const sources = sections.map(section => ({
    articles: readAppealArticles(section.verbatimArticles),
    principles: readAppealPrinciples(section.cassationPrinciples),
    notes: firstAppealText(section.applicationNotes, section.reasoning),
  })).filter(section => section.articles.length || section.principles.length || section.notes);
  if (sources.length) return sources;

  const articles = readAppealItems(basis?.laws);
  const principles = readAppealItems(basis?.precedents);
  return articles.length || principles.length ? [{ articles, principles, notes: undefined }] : [];
}
