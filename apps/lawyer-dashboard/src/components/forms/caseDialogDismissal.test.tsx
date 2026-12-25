import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import { store } from '../../redux/store';
import AddNewCaseFromOCRForm from './AddNewCaseFromOCRForm';

const onClose = vi.fn();
beforeEach(() => {
  onClose.mockClear();
  Element.prototype.scrollTo ??= () => {};
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(api, 'get').mockResolvedValue({ data: { data: { items: [], data: [], totalPages: 1 } } });
  render(<Provider store={store}><MemoryRouter><AddNewCaseFromOCRForm onClose={onClose} useExtractedData={false} /></MemoryRouter></Provider>);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const escape = () => fireEvent.keyDown(screen.getAllByRole('dialog').at(-1)!, { key: 'Escape' });

it('closes an untouched dialog directly', async () => {
  escape();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it('asks before Escape drops the typed case details', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /متابعة|التالي/ }));
  const title = await screen.findByRole('textbox', { name: /عنوان القضية|اسم القضية/ });
  fireEvent.change(title, { target: { value: 'قضية إيجار' } });
  escape();
  fireEvent.click(await screen.findByRole('button', { name: 'متابعة الكتابة' }));
  expect(onClose).not.toHaveBeenCalled();
  expect(title).toHaveValue('قضية إيجار');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'إغلاق بدون حفظ' })).toBeNull());
  escape();
  fireEvent.click(await screen.findByRole('button', { name: 'إغلاق بدون حفظ' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});
