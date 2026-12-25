import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AppRouter from './AppRouter';

vi.mock('./PublicRoute', () => ({ default: () => <p>Session check</p> }));
vi.mock('./AdminRoute', () => ({ default: () => <p>Admin session required</p> }));
vi.mock('../layout/Layout', () => ({ default: () => null }));
vi.mock('../pages/auth/AuthLayout', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it.each([
  ['/privacy-policy', 'سياسة الخصوصية'],
  ['/terms-conditions', 'الشروط والأحكام'],
])('opens %s without checking the visitor’s session', async (path, name) => {
  window.history.replaceState(null, '', path);
  render(<AppRouter />);
  expect(await screen.findByRole('heading', { name, level: 1 })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'العودة' }).getAttribute('href')).toBe('/auth/login');
});

it('keeps the administration dashboard behind the admin session check', () => {
  window.history.replaceState(null, '', '/lawyers');
  render(<AppRouter />);
  expect(screen.getByText('Admin session required')).toBeTruthy();
});
