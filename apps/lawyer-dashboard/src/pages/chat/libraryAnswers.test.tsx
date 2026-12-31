import { configureStore } from '@reduxjs/toolkit';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import AskLibrary from '../legalLibrary/AskLibrary';
import Chat from './Chat';

vi.mock('../../APIs/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

it('asks once from the library page and opens the source behind a number', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: { data: { conversationId: 'talk-1', messages: [{
    role: 'assistant', content: 'يلزم التعويض [1].', unverified: ['المادة 178'],
    sources: [{ label: 'القانون المدني، المادة 163', text: 'كل خطأ سبب ضررا', basis: 'نص المادة', link: 'https://example.org/1', place: 'laws/civil?item=163' }],
  }] } } });
  const store = configureStore({ reducer: { auth: () => ({ user: { userId: 'lawyer-a' } }) } });
  render(<Provider store={store}><MemoryRouter initialEntries={['/legal-library']}><Routes>
    <Route path="/legal-library" element={<AskLibrary />} />
    <Route path="/legal-library/ask" element={<Chat library />} />
  </Routes></MemoryRouter></Provider>);

  fireEvent.change(screen.getByRole('textbox', { name: 'اسأل المكتبة' }), { target: { value: 'اتخبطت بعربية' } });
  fireEvent.click(screen.getByRole('button', { name: 'اسأل' }));
  fireEvent.click(await screen.findByRole('button', { name: 'المصدر 1' }));

  expect(api.post).toHaveBeenCalledTimes(1);
  expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({ message: 'اتخبطت بعربية', fromLibrary: true });
  // jsdom keeps the entry animation's opacity, so check that the source itself is open.
  expect(screen.getByText('كل خطأ سبب ضررا').closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('link', { name: 'افتحه في المكتبة' })).toHaveAttribute('href', '/legal-library/laws/civil?item=163');
  expect(screen.getByText(/المادة 178/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'إرفاق لائحة' })).toBeNull();
});
