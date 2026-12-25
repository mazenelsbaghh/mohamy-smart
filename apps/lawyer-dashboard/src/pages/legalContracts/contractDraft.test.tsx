import { AxiosError, type AxiosResponse } from 'axios';
import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import legalContracts from '../../redux/legalContracts/legalContractsSlice';
import { caseContentKey } from '../../utils/caseContentStorage';
import { hasUnsavedWork } from '../../utils/unsavedWork';
import AddNewContractsForm from './AddNewContractsForm';
import ContractDetails from './ContractDetails';

const draftKey = caseContentKey('contract-draft', 'lawyer-a');
const template = { id: 't1', title: 'صيغة إيجار', contractTypeCode: 'lease', clauses: 'بند أول' };
const contract = { contractId: 'c1', contractTypeCode: 'lease', contractTypeName: 'عقد إيجار', clientId: 'client-1', clientName: 'منى',
  inputDetails: '', customClauses: null, generatedContent: 'البند الأول: التمهيد\nنص البند', status: 'Generated', createdAtUtc: '2026-12-01' };
let details: Record<string, unknown>;

beforeEach(() => {
  details = contract;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('scrollTo', () => {});
  vi.spyOn(api, 'get').mockImplementation(async url => {
    if (url.includes('/templates')) return { data: { data: [template] } };
    if (url.includes('/types')) return { data: { succeeded: true, data: [{ code: 'lease', displayNameAr: 'عقد إيجار', description: null, displayOrder: 1 }] } };
    if (url.includes('/LegalContracts/c1')) return { data: { succeeded: true, data: details } };
    return { data: { data: { items: [{ id: 'client-1', clientName: 'منى' }], totalPages: 1 } } };
  });
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(path = '/new') {
  const store = configureStore({ reducer: {
    legalContracts, auth: () => ({ user: { userId: 'lawyer-a', profileId: 'p' } }), subscription: () => ({}),
  } });
  return render(<Provider store={store}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/new" element={<AddNewContractsForm />} />
    <Route path="/legal-contracts/:id" element={<ContractDetails />} />
  </Routes></MemoryRouter></Provider>);
}
const click = async (name: string | RegExp) => { await act(async () => { fireEvent.click(await screen.findByRole('button', { name })); }); };
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fillWizard() {
  await screen.findByRole('option', { name: /صيغة إيجار/ });
  await click(/متابعة إلى الأطراف/);
  await screen.findByRole('option', { name: /منى/ });
  fireEvent.change(screen.getByLabelText('الموكل المسجل (الطرف الأول)'), { target: { value: 'client-1' } });
  type('اسم الطرف 2', 'سامي');
  await click(/متابعة إلى البنود/);
  type('موضوع العقد', 'إيجار شقة سكنية بالقاهرة');
  await click(/متابعة إلى المراجعة/);
}

it('restores the wizard after a refresh and drops it when the lawyer starts over', async () => {
  const page = open();
  await screen.findByRole('option', { name: /صيغة إيجار/ });
  expect(hasUnsavedWork()).toBe(false);
  expect(sessionStorage.getItem(draftKey)).toBeNull();
  await fillWizard();
  expect(hasUnsavedWork()).toBe(true);
  page.unmount();
  expect(hasUnsavedWork()).toBe(false);

  open();
  await screen.findByRole('heading', { name: 'مراجعة بيانات العقد' });
  expect(screen.getByText('سامي')).toBeInTheDocument();
  await click('حذف المسودة وبدء عقد جديد');
  expect(screen.queryByText('سامي')).toBeNull();
  expect(sessionStorage.getItem(draftKey)).toBeNull();
});

it('shows the cost, explains missing points without losing the draft, then clears it on success', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(
    new AxiosError('payment', undefined, undefined, undefined, { status: 402, data: {} } as AxiosResponse));
  open();
  await fillWizard();
  expect(screen.getByText(/نقطة واحدة/)).toBeInTheDocument();
  await click('صياغة العقد الآن');
  expect(await screen.findByRole('alert')).toHaveTextContent('رصيد النقاط لا يكفي لصياغة العقد');
  expect(screen.getByRole('link', { name: 'عرض الباقات والرصيد' })).toHaveAttribute('href', '/subscription');
  expect(sessionStorage.getItem(draftKey)).toContain('سامي');

  details = { ...contract, incompleteSections: ['المقابل المالي', 'مدة العقد'] };
  post.mockResolvedValueOnce({ data: { succeeded: true, data: details } });
  await click('صياغة العقد الآن');
  expect(await screen.findByText('المقابل المالي')).toBeInTheDocument();
  expect(screen.getByText('العقد يحتاج إلى استكمال قبل استخدامه.')).toBeInTheDocument();
  expect(sessionStorage.getItem(draftKey)).toBeNull();
});

it('shows older contracts without a warning', async () => {
  open('/legal-contracts/c1');
  await waitFor(() => expect(screen.getAllByText('عقد إيجار').length).toBeGreaterThan(0));
  expect(screen.queryByText('العقد يحتاج إلى استكمال قبل استخدامه.')).toBeNull();
});
