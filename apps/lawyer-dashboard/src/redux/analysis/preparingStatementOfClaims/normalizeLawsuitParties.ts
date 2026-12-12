import type { TLawsuitParties } from '../../shared/workflowTypes';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

const asText = (value: unknown): string => typeof value === 'string' || typeof value === 'number' ? String(value) : '';

export function normalizeLawsuitParties(value: unknown, caseId: string): TLawsuitParties | null {
  const raw = asRecord(value);
  const source = Array.isArray(value) ? value : raw?.parties ?? raw?.Parties;
  if (!Array.isArray(source)) return null;

  const parties = source.flatMap((item, index) => {
    const party = asRecord(item);
    if (!party) return [];

    return [{
      id: asText(party.id ?? party.Id) || String(index + 1),
      name: asText(party.name ?? party.Name),
      role: asText(party.role ?? party.Role),
      type: asText(party.type ?? party.Type),
      legalCapacity: asText(party.legalCapacity ?? party.legal_capacity ?? party.LegalCapacity),
      address: asText(party.address ?? party.Address),
      nationalId: asText(party.nationalId ?? party.national_id ?? party.NationalId),
    }];
  });
  return { caseId, parties };
}
