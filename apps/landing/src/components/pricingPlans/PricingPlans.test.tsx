// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../../lib/api';
import PricingPlans from './PricingPlans';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('keeps the displayed price, days and sign-up link on the same cycle', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [{
    id: 7, name: 'باقة المكتب', price: 125, durationDays: 7, aiRequestsLimit: 50,
    hasYearlyOption: true, yearlyPrice: 1500, yearlyDurationDays: 360,
  }] } });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PricingPlans />));
    const link = host.querySelector('.plan-btn')!;
    expect(link.getAttribute('href')).toMatch(/sign-up\?plan=7&cycle=monthly$/);
    expect(host.querySelector('h3')?.textContent).toMatch(/125.*7 يوم/);
    const yearly = Array.from(host.querySelectorAll('button')).find(button => button.textContent?.trim() === 'سنوي');
    await act(async () => yearly!.click());
    expect(host.querySelector('h3')?.textContent).toMatch(/1500.*360 يوم/);
    expect(link.getAttribute('href')).toMatch(/sign-up\?plan=7&cycle=yearly$/);
  } finally {
    await act(async () => root.unmount());
  }
});

it('keeps the landing page available if the plans response is malformed', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: '<html></html>' });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PricingPlans />));
    expect(host.textContent).toContain('تعذّر تحميل الباقات');
    expect(host.querySelector('button')?.textContent).toBe('إعادة المحاولة');
  } finally {
    await act(async () => root.unmount());
  }
});
