import { normalizeDigits } from '@mohamy/shared-utils';

const decimalOrGroupedAmount = /^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/;

export function parseCalculatorAmount(value: string): number | null {
  const normalized = normalizeDigits(value.trim()).replaceAll('٬', ',').replaceAll('٫', '.');
  if (!normalized) return 0;
  if (!decimalOrGroupedAmount.test(normalized)) return null;

  const amount = Number(normalized.replaceAll(',', ''));
  return Number.isFinite(amount) ? amount : null;
}
