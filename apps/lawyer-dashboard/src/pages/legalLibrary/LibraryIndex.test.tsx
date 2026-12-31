import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import LibraryIndex from './LibraryIndex';

const store = configureStore({ reducer: { auth: () => ({ user: { userId: 'u' } }) } });
const show = (at: string) => render(<Provider store={store}><MemoryRouter initialEntries={[at]}><Routes>
  <Route path="/legal-library/laws" element={<LibraryIndex />} />
  <Route path="/legal-library/rulings" element={<LibraryIndex rulings />} />
</Routes></MemoryRouter></Provider>);
const asked = () => decodeURIComponent(String(vi.mocked(api.get).mock.lastCall![0]).replace(/\+/g, ' '));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, 'get').mockImplementation(async url => ({ data: { data: String(url).includes('/rulings')
    ? { total: 61, start: 0, groups: { 'محكمة النقض': 61 }, items: [{ id: '9', title: 'نقض مدني، الطعن رقم 618 لسنة 70 ق', text: 'دفع العربون وقت العقد', marks: ['العربون'], basis: 'ملخص' }] }
    : { total: 1, start: 0, groups: { 'قانون': 1 }, items: [{ id: 'civil', title: 'القانون المدني رقم 131 لسنة 1948', kind: 'قانون', size: 1093 }] } } }));
});

it('opens a law with its articles from the full list', async () => {
  show('/legal-library/laws');
  expect(await screen.findByRole('link', { name: /القانون المدني/ })).toHaveAttribute('href', '/legal-library/laws/civil');
  fireEvent.click(screen.getByRole('button', { name: 'لوائح ٠' }));
  await waitFor(() => expect(asked()).toContain('kind=لائحة'));
});

it('starts with cassation and keeps the search while turning pages', async () => {
  show('/legal-library/rulings');
  expect(await screen.findByRole('link', { name: /الطعن رقم 618/ })).toHaveAttribute('href', '/legal-library/rulings/9');
  expect(asked()).toContain('court=محكمة النقض');
  expect(screen.getByText('العربون').tagName).toBe('MARK');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'عربون' } });
  fireEvent.click(screen.getByRole('button', { name: 'بحث' }));
  await waitFor(() => expect(asked()).toContain('q=عربون'));
  fireEvent.click(await screen.findByRole('button', { name: 'التالي' }));
  await waitFor(() => expect(asked()).toMatch(/start=30.*q=عربون/));
});
