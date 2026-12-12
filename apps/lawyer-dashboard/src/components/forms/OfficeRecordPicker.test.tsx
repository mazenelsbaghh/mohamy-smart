import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FormEvent } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import { OfficeRecordPicker } from './OfficeRecordPicker';

vi.mock('../../APIs/api', () => ({ default: { get: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('moves from case search to the result selector without submitting its enclosing form', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.mocked(api.get).mockResolvedValue({
    data: { data: { items: [{ id: '104', title: 'قضية أحمد حسن', number: '١٠٤' }], totalPages: 1 } },
  });
  const submit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
  render(
    <form onSubmit={submit}>
      <OfficeRecordPicker resource="Case" label="القضية" value={null} onChange={vi.fn()} />
      <button type="submit">حفظ</button>
    </form>,
  );

  await screen.findByRole('option', { name: /قضية أحمد حسن/ });
  const search = screen.getByRole('searchbox', { name: 'ابحث برقم القضية أو اسمها' });
  const cases = screen.getByRole('combobox', { name: 'القضية' });

  expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
  expect(cases).toHaveFocus();
  expect(cases).toHaveValue('');
  expect(submit).not.toHaveBeenCalled();
});
