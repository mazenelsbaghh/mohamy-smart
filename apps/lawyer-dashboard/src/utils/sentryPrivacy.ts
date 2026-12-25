import type { Breadcrumb, Event } from '@sentry/react';

// Error reports leave the office, so they carry where a failure happened and never what the lawyer wrote.
const withoutQuery = (url: string) => url.replace(/[?#].*$/, '');

const withoutText = (message: string) => message
  .replace(/([^\s?#]*\/[^\s?#]*)[?#]\S*/g, '$1')
  .replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, '"[removed]"')
  .replace(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF][\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF\s\d.,،؛:؟()\-/]*/g, '[removed]')
  .slice(0, 300);

export function safeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  // Console output can print any value, including case text.
  if (breadcrumb.category === 'console') return null;
  const data: Record<string, unknown> = {};
  for (const key of ['method', 'status_code']) if (breadcrumb.data?.[key] !== undefined) data[key] = breadcrumb.data[key];
  for (const key of ['url', 'from', 'to']) {
    const url: unknown = breadcrumb.data?.[key];
    if (typeof url === 'string') data[key] = withoutQuery(url);
  }
  return {
    ...breadcrumb,
    // Click and typing breadcrumbs describe the element by its label, which often names a client.
    message: breadcrumb.message && withoutText(breadcrumb.message.replace(/\[[^\]]*\]/g, '')),
    data,
  };
}

export function withoutCaseText<T extends Event>(event: T): T {
  const safe = { ...event };
  delete safe.extra;
  safe.request = event.request?.url ? { url: withoutQuery(event.request.url) } : undefined;
  safe.message = event.message && withoutText(event.message);
  safe.breadcrumbs = event.breadcrumbs?.flatMap(item => safeBreadcrumb(item) ?? []);
  if (event.exception) {
    safe.exception = { ...event.exception, values: event.exception.values?.map(item => ({
      ...item, value: item.value && withoutText(item.value),
    })) };
  }
  safe.spans = event.spans?.map(span => ({
    ...span,
    description: span.description && withoutText(span.description),
    data: {},
  }));
  return safe;
}
