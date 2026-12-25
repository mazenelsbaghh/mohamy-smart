import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { startupSkeleton } from '../../../../../packages/shared-ui/startup';

describe('first paint without the application bundle', () => {
  it.each([
    ['lawyer', '/auth/login?next=/', '.ms-auth[data-view=login]'],
    ['lawyer', '/AUTH/', '.ms-auth[data-view=signup]'],
    ['lawyer', '/auth/sign-up', '.ms-auth[data-view=signup]'],
    ['lawyer', '/auth/forgot-password', '.ms-auth[data-view=recovery]'],
    ['lawyer', '/auth/verify-phone', '.ms-auth[data-view=otp]'],
    ['admin', '/auth/login', '.ms-auth[data-view=admin]'],
    ['admin', '/lawyers', '.ms-office'],
    ['lawyer', '/clients', '.ms-office'],
    ['lawyer', '/privacy-policy', '.ms-page'],
  ])('shows the %s skeleton for %s', (app, path, selector) => {
    const html = readFileSync(`../${app}-dashboard/index.html`, 'utf8');
    const output = startupSkeleton(app === 'admin').transformIndexHtml(html);
    // Execute the local bootstrap only. External modules and resources stay disabled.
    const dom = new JSDOM(output, {
      url: 'https://example.test' + path,
      runScripts: 'dangerously',
      beforeParse(window) { window.localStorage.setItem('theme', 'dark'); },
    });
    try {
      const root = dom.window.document.querySelector('#root')!;
      expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(root.querySelector(selector + ' .ms-bar')).toBeTruthy();
      expect(root.querySelector('input, button, a, [tabindex]')).toBeNull();
      if (selector === '.ms-office') expect(root.firstElementChild?.getAttribute('data-theme')).toBe('dark');
    } finally {
      dom.window.close();
    }
  });
});
