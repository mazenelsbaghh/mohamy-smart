import { normalizeDigits } from '@mohamy/shared-utils';

const phoneSearchPattern = /^\+?\d+$/;

export function compactClientPhone(value: string) {
  return normalizeDigits(value).replace(/[\s().-]/g, '');
}

export function normalizeClientSearch(query: string) {
  const phone = compactClientPhone(query);
  return phoneSearchPattern.test(phone) ? phone : query;
}

export function clientSearchDirection(query: string) {
  return phoneSearchPattern.test(compactClientPhone(query)) ? 'ltr' : undefined;
}
