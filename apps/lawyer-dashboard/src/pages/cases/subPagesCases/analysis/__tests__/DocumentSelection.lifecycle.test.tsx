import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';

const mockNavigate = vi.fn();
const mockDispatch = vi.fn().mockReturnValue({ unwrap: () => Promise.resolve({ id: 42 }), type: 'mock/dispatch' });
const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useParams: () => ({ id: 'case-123' }),
    useLocation: () => ({ pathname: '/cases/case-123/analysis', state: 'واقعة تجريبية', search: '' }),
    useSearchParams: () => [new URLSearchParams()],
  };
});

vi.mock('../../../../hooks/reduxHooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (s: unknown) => unknown) => selector(mockRootState()),
}));

vi.mock('../../../../redux/cases/thunk/thunkGetSingleCase', () => ({
  default: Object.assign(vi.fn(), {
    pending: { type: 'cases/thunkGetSingleCase/pending' },
    fulfilled: { type: 'cases/thunkGetSingleCase/fulfilled' },
    rejected: { type: 'cases/thunkGetSingleCase/rejected' },
  }),
}));

vi.mock('../../../../../APIs/api', () => ({
  default: {
    get: mockGet,
  },
}));

vi.mock('../../../../../redux/aiJobs/thunk/thunkGetAllAiJobs', () => ({
  default: Object.assign(vi.fn().mockReturnValue({ type: 'aiJobs/getAll/mock' }), {
    pending: { type: 'aiJobs/getAll/pending' },
    fulfilled: { type: 'aiJobs/getAll/fulfilled' },
    rejected: { type: 'aiJobs/getAll/rejected' },
  }),
}));

let _caseOverrides: Record<string, unknown> | null = null;
let _aiJobsOverrides: Record<string, unknown> = {};

function mockRootState() {
  return {
    cases: {
      singleCase: _caseOverrides ? { id: 'case-123', title: 'قضية تجريبية', status: 'Active', facts: 'واقعة تجريبية', ..._caseOverrides } : null,
      loading: _caseOverrides ? 'succeeded' : 'idle',
    },
    aiJobs: { jobs: _aiJobsOverrides, loading: 'idle', error: null, activeRunId: null },
  };
}

function makeStore() {
  return configureStore({
    reducer: {
      cases: () => mockRootState().cases,
      aiJobs: () => mockRootState().aiJobs,
    },
  });
}

function renderDocumentSelection(searchParams?: string) {
  const entry = searchParams
    ? `/cases/case-123/analysis?${searchParams}`
    : '/cases/case-123/analysis';

  return render(
    <Provider store={makeStore()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/cases/:id/analysis" element={<DocumentSelection />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

let DocumentSelection: React.ComponentType;

beforeEach(async () => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue({ data: { data: [] } });
  _caseOverrides = null;
  _aiJobsOverrides = {};

  vi.resetModules();

  vi.doMock('react-router-dom', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-router-dom')>();
    return {
      ...actual,
      useNavigate: () => mockNavigate,
      useParams: () => ({ id: 'case-123' }),
      useLocation: () => ({ pathname: '/cases/case-123/analysis', state: 'واقعة تجريبية', search: '' }),
      useSearchParams: () => [new URLSearchParams()],
    };
  });

  const mod = await import('../DocumentSelection');
  DocumentSelection = mod.default;
});

describe('DocumentSelection lifecycle', () => {
  it('T081: start action on a case with no progress creates a first run at stage 1', async () => {
    _caseOverrides = {
      id: 'case-123',
      title: 'قضية تجريبية',
      status: 'Active',
      facts: 'واقعة تجريبية',
    };

    renderDocumentSelection();

    const startButtons = screen.getAllByRole('button', { name: 'مذكرة دفاع' });
    expect(startButtons.length).toBeGreaterThan(0);
    expect(screen.queryByText('بدء إصدار جديد')).toBeNull();
    await waitFor(() => expect(startButtons[0]).toBeEnabled());

    await import('react').then((react) => {
      return react.act(async () => {
        fireEvent.click(startButtons[0]);
      });
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);

    const navigatedPath = mockNavigate.mock.calls[0][0] as string;
    expect(navigatedPath).toContain('fresh=1');
  });

  it('offers to resume the existing draft before starting a new version', async () => {
    _caseOverrides = {};
    mockGet.mockImplementation(async (url: string) => ({ data: { data: url.startsWith('/AppealBrief/case/')
      ? [{ id: 219, caseId: 'case-123', currentAccessibleStep: 1, status: 'InProgress' }]
      : [] } }));
    renderDocumentSelection();

    await screen.findByRole('heading', { name: 'مسودة بدأت فيها' });
    fireEvent.click(screen.getByRole('button', { name: 'صحيفة الاستئناف', exact: true }));
    const choice = within(await screen.findByRole('dialog', { name: 'صحيفة الاستئناف' }));
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.click(choice.getByRole('button', { name: 'استكمال المسودة' }));
    expect(mockNavigate).toHaveBeenCalledWith(
      '/cases/case-123/document-selection/appeal-brief?workflowId=219',
      { state: 'واقعة تجريبية' },
    );
  });

  it('opens a completed version directly from the document picker', async () => {
    _caseOverrides = {};
    mockGet.mockImplementation(async (url: string) => ({ data: { data: url.startsWith('/AppealBrief/case/')
      ? [{ id: 219, caseId: 'case-123', currentAccessibleStep: 6, status: 'Completed' }]
      : [] } }));
    renderDocumentSelection();

    const completed = await screen.findByRole('link', { name: 'فتح الإصدار المكتمل من صحيفة الاستئناف' });
    expect(completed).toHaveAttribute('href', '/cases/case-123/document-selection/appeal-brief?workflowId=219');
    expect(screen.queryByRole('heading', { name: 'مسودة بدأت فيها' })).not.toBeInTheDocument();
  });

  it('T082: offers only other saved drafts and opens the selected version', async () => {
    _caseOverrides = {};
    mockGet.mockImplementation(async (url: string) => {
      if (url.startsWith('/SmartAnalysis/case/')) {
        return { data: { data: {
          caseId: 'case-123', status: 'InProgress', step5Output: '<p>مذكرة</p>', lastSavedAt: '2026-12-09T08:00:00Z',
        } } };
      }
      if (url.startsWith('/AppealBrief/case/')) {
        return { data: { data: [{
          id: 219, caseId: 'case-123', currentAccessibleStep: 1, status: 'InProgress', updatedAt: '2026-12-09T07:45:00Z',
        }] } };
      }
      return { data: { data: [] } };
    });
    renderDocumentSelection();

    const details = await screen.findByRole('region', { name: 'مسودات أخرى في القضية' });
    const resume = within(details).getByRole('button', { name: 'استكمال صحيفة الاستئناف' });
    expect(resume).toBeVisible();
    expect(within(details).getAllByRole('button')).toEqual([resume]);
    expect(within(details).getByText('بيانات الحكم')).toBeVisible();
    fireEvent.click(resume);
    expect(mockNavigate).toHaveBeenLastCalledWith(
      '/cases/case-123/document-selection/appeal-brief?workflowId=219',
      { state: 'واقعة تجريبية' },
    );
  });

  it('finds a saved draft after retrying a failed draft search', async () => {
    _caseOverrides = {};
    mockGet.mockImplementation(async (url: string) => {
      if (url.startsWith('/AppealBrief/case/')) throw new Error('draft service unavailable');
      return { data: { data: [] } };
    });
    renderDocumentSelection();

    const retry = await screen.findByRole('button', { name: 'إعادة تحميل المسودات' });
    fireEvent.click(screen.getByRole('button', { name: 'صحيفة الاستئناف', exact: true }));
    const choice = within(await screen.findByRole('dialog', { name: 'صحيفة الاستئناف' }));
    expect(choice.getByText(/تعذّر التحقق من المسودة الحالية/)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.click(choice.getByRole('button', { name: 'إلغاء' }));
    mockGet.mockImplementation(async (url: string) => ({ data: { data: url.startsWith('/AppealBrief/case/')
      ? [{ id: 219, caseId: 'case-123', currentAccessibleStep: 1, status: 'InProgress' }]
      : [] } }));
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'مسودة بدأت فيها' })).toBeVisible();
    expect(screen.getByText('صحيفة الاستئناف', { selector: 'b' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'إعادة تحميل المسودات' })).toBeNull();
  });

  it('shows active AI job progress instead of a fresh start action', async () => {
    _caseOverrides = {
      id: 'case-123',
      title: 'قضية تجريبية',
      status: 'Active',
      facts: 'واقعة تجريبية',
    };
    _aiJobsOverrides = {
      FactAnalysis: {
        id: 'job-active',
        caseId: 'case-123',
        stepType: 'FactAnalysis',
        status: 'Processing',
        resultJson: null,
        errorMessage: null,
        createdAt: '2026-04-30T00:00:00.000Z',
        completedAt: null,
        runId: null,
        workflowType: null,
        stepNumber: null,
      },
    };

    renderDocumentSelection();

    const progressLabels = await screen.findAllByText('جاري تحميل الخطوة الأولى');
    expect(progressLabels.length).toBeGreaterThan(0);

    const progressButton = progressLabels.find((label) => label.closest('button'));
    expect(progressButton).toBeDefined();
    fireEvent.click(progressButton!.closest('button')!);

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const navigatedPath = mockNavigate.mock.calls[0][0] as string;
    expect(navigatedPath).toContain('/defense-memo');
    expect(navigatedPath).not.toContain('fresh=1');
  });
});
