import { normalizeDigits } from '@mohamy/shared-utils';
import type { TLawsuitRequests } from '../../shared/workflowTypes';

const asRecord = (value: unknown): Record<string, unknown> => (
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
);

const asText = (value: unknown): string => typeof value === 'string' ? value : '';

function normalizeItems(value: unknown): TLawsuitRequests['principalRequests'] {
  if (!Array.isArray(value)) return [];

  return value.map(asRecord).flatMap(item => {
    const requestText = asText(item.requestText ?? item.request_text ?? item.RequestText);
    if (!requestText.trim()) return [];

    const id = item.id ?? item.Id;
    const number = item.requestNumber ?? item.request_number ?? item.RequestNumber;
    return [{
      id: typeof id === 'number' || typeof id === 'string' ? String(id) : '',
      requestNumber: typeof number === 'number' ? number : Number(normalizeDigits(asText(number))),
      requestText,
      legalReference: asText(item.legalReference ?? item.legal_reference ?? item.LegalReference),
    }];
  }).map((item, index) => ({
    ...item,
    id: item.id || String(index + 1),
    requestNumber: Number.isSafeInteger(item.requestNumber) && item.requestNumber > 0 ? item.requestNumber : index + 1,
  }));
}

export function normalizeLawsuitRequests(value: unknown, caseId: string): TLawsuitRequests | null {
  const raw = asRecord(value);
  if (!Object.keys(raw).length) return null;

  return {
    caseId: asText(raw.caseId ?? raw.CaseId) || caseId,
    principalRequests: normalizeItems(raw.principalRequests ?? raw.principal_requests ?? raw.PrincipalRequests),
    subsidiaryRequests: normalizeItems(raw.subsidiaryRequests ?? raw.subsidiary_requests ?? raw.SubsidiaryRequests),
    proceduralRequests: normalizeItems(raw.proceduralRequests ?? raw.procedural_requests ?? raw.ProceduralRequests),
  };
}
