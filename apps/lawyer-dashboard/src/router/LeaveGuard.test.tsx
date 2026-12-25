import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerUnsavedWork } from '../utils/unsavedWork';
import LeaveGuard from './LeaveGuard';

let unregister: () => void;
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { unregister(); cleanup(); vi.unstubAllGlobals(); });

function openPage() {
  const router = createMemoryRouter([{
    element: <><LeaveGuard /><Link to="/clients">الموكلون</Link><Link to="?stage=2">المرحلة</Link><Outlet /></>,
    children: [{ path: '/memo', element: <p>المذكرة</p> }, { path: '/clients', element: <p>قائمة الموكلين</p> }],
  }], { initialEntries: ['/memo'] });
  render(<RouterProvider router={router} />);
}

it('saves pending edits and then follows the link without asking', async () => {
  let dirty = true;
  const save = vi.fn(async () => { dirty = false; });
  unregister = registerUnsavedWork({ isDirty: () => dirty, save });
  openPage();
  fireEvent.click(screen.getByRole('link', { name: 'الموكلون' }));
  await screen.findByText('قائمة الموكلين');
  expect(save).toHaveBeenCalledTimes(1);
});

it('asks before dropping work that cannot be saved and keeps the lawyer on the page', async () => {
  unregister = registerUnsavedWork({ isDirty: () => true, leaveMessage: 'بيانات العقد لم تُحفظ' });
  openPage();
  fireEvent.click(screen.getByRole('link', { name: 'المرحلة' }));
  expect(screen.queryByText('بيانات العقد لم تُحفظ')).toBeNull();

  fireEvent.click(screen.getByRole('link', { name: 'الموكلون' }));
  fireEvent.click(await screen.findByRole('button', { name: 'البقاء في الصفحة' }));
  await waitFor(() => expect(screen.queryByText('بيانات العقد لم تُحفظ')).toBeNull());
  expect(screen.getByText('المذكرة')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('link', { name: 'الموكلون', hidden: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'مغادرة الصفحة' }));
  await screen.findByText('قائمة الموكلين');
});
