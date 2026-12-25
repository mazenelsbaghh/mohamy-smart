import { expect, it } from 'vitest';
import { safeBreadcrumb, withoutCaseText } from './sentryPrivacy';

it('reports where an error happened without what the lawyer wrote', () => {
  const event = withoutCaseText({
    type: undefined,
    message: 'Failed for أحمد محمد',
    extra: { form: 'وقائع' },
    request: { url: 'https://app.test/cases/1?q=أحمد', data: 'وقائع', query_string: 'q=1', cookies: { a: 'b' }, headers: { Referer: 'x?q=1' } },
    exception: { values: [{ type: 'SyntaxError', value: 'Unexpected token, "وقائع القضية" is not valid JSON at /Case?search=mona' }] },
    breadcrumbs: [{ category: 'console', message: 'text' }, { category: 'xhr', data: { method: 'GET', status_code: 500, url: '/Case?search=mona', body: 'x' } }],
  });
  expect(JSON.stringify(event)).not.toMatch(/[\u0600-\u06FF]|mona|q=1|cookies|extra"/);
  expect(event.request).toEqual({ url: 'https://app.test/cases/1' });
  expect(event.exception?.values?.[0].type).toBe('SyntaxError');
  expect(event.breadcrumbs).toEqual([{ category: 'xhr', message: undefined, data: { method: 'GET', status_code: 500, url: '/Case' } }]);
  expect(safeBreadcrumb({ category: 'ui.click', message: 'div > button.link[aria-label="Mona vs Sami"]' })?.message).toBe('div > button.link');
});
