import { formatDate } from '@mohamy/shared-utils';
import { normalizeCaseSearchText } from './caseSearch';

type CasePickerRecord = {
  id: string | number;
  label: string;
  caption?: string;
  clientName?: string;
  apponentName?: string;
  creationDate?: string;
};

export function describeSimilarCases(records: readonly CasePickerRecord[]) {
  const groups = new Map<string, CasePickerRecord[]>();
  for (const record of records) {
    const key = normalizeCaseSearchText([record.label, record.caption].join(' · '));
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }

  const descriptions = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const record of group) {
      const creationDate = formatDate(record.creationDate);
      const details = [
        record.clientName && `الموكل: ${record.clientName}`,
        record.apponentName && `الخصم: ${record.apponentName}`,
        creationDate !== '-' && `تاريخ الإنشاء: ${creationDate}`,
      ].filter(Boolean).join(' · ');
      if (details) descriptions.set(String(record.id), details);
    }
  }
  return descriptions;
}
