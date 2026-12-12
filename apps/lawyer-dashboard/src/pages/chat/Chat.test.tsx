import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import Chat from './Chat';

vi.mock('../../APIs/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('navigates and attaches a regulation without sending the question', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.mocked(api.get).mockResolvedValue({
    data: { data: { data: [
      { id: '3', title: 'لائحة تنظيم العمل', regulationNumber: '٣', issuingAuthority: 'المكتب' },
      { id: '4', title: 'لائحة الإجازات', regulationNumber: '٤', issuingAuthority: 'المكتب' },
    ] } },
  });
  const store = configureStore({ reducer: { auth: () => ({ user: null }) } });
  render(<Provider store={store}><MemoryRouter><Chat /></MemoryRouter></Provider>);

  const question = screen.getByRole('textbox', { name: 'اكتب سؤالك القانوني' });
  fireEvent.change(question, { target: { value: 'ما البنود الخاصة بساعات العمل؟' } });
  fireEvent.click(screen.getByRole('button', { name: 'إرفاق لائحة' }));
  const search = screen.getByRole('searchbox', { name: 'ابحث باسم اللائحة أو رقمها' });
  const firstResult = await screen.findByRole('option', { name: /لائحة تنظيم العمل/ });

  // A canceled keydown prevents the browser's implicit form submission from the search input.
  expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
  expect(firstResult).toHaveFocus();

  const secondResult = screen.getByRole('option', { name: /لائحة الإجازات/ });
  fireEvent.keyDown(firstResult, { key: 'ArrowDown' });
  expect(secondResult).toHaveFocus();
  fireEvent.keyDown(secondResult, { key: 'Home' });
  expect(firstResult).toHaveFocus();
  fireEvent.keyDown(firstResult, { key: 'ArrowUp' });
  expect(search).toHaveFocus();
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(firstResult).toHaveFocus();
  fireEvent.keyDown(firstResult, { key: 'End' });
  expect(secondResult).toHaveFocus();
  fireEvent.click(secondResult);

  expect(screen.getByRole('button', { name: 'إزالة اللائحة المختارة' })).toBeVisible();
  expect(question).toHaveFocus();
  expect(question).toHaveValue('ما البنود الخاصة بساعات العمل؟');
  expect(api.post).not.toHaveBeenCalled();
});
