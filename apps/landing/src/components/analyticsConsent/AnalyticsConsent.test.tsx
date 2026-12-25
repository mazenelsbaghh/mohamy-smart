// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AnalyticsConsent from './AnalyticsConsent';

vi.mock('next/script', () => ({ default: ({ id, src }: { id?: string; src?: string }) => <i data-script={id ?? src} /> }));

beforeEach(() => { localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
afterEach(() => vi.unstubAllGlobals());

const visit = async (press?: string) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(<AnalyticsConsent />));
  const buttons = Array.from(host.querySelectorAll('button'));
  if (press) await act(async () => buttons.find(button => button.textContent === press)!.click());
  const seen = { asked: buttons.length > 0, open: !!host.querySelector('section'), scripts: host.querySelectorAll('[data-script]').length };
  await act(async () => root.unmount());
  return seen;
};

it('loads nothing before an answer', async () => {
  expect(await visit()).toEqual({ asked: true, open: true, scripts: 0 });
});

it('remembers a refusal and never loads analytics', async () => {
  expect(await visit('رفض')).toEqual({ asked: true, open: false, scripts: 0 });
  expect(await visit()).toEqual({ asked: false, open: false, scripts: 0 });
});

it('remembers an acceptance and loads analytics', async () => {
  expect(await visit('موافق')).toEqual({ asked: true, open: false, scripts: 4 });
  expect(await visit()).toEqual({ asked: false, open: false, scripts: 4 });
});
