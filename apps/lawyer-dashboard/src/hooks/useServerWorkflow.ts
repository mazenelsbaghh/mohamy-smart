import { drainSelection, pendingSelection, stageSelection, type DraftSelection } from './selectionQueue';
import { useReducer, useLayoutEffect, useCallback, useEffect, useRef, useState } from 'react';
import { sileo } from 'sileo';
import api from '../APIs/api';
import { notifyPointChange } from '../APIs/pointChanges';
import { registerUnsavedWork } from '../utils/unsavedWork';

export type ReviewDecision = { action: 'confirm' | 'replace' | 'omit'; value?: string };
export type WorkflowExecution = {
  knowledge?: { notes: string[]; sources: { label: string; link: string; text?: string | null; basis?: string | null; place?: string | null }[] } | null;
  report?: {findings: { quote: string; question: string; reason: string }[]};
  decisions?: ReviewDecision[];
  updatedAt?: string;
  etaMinutes?: number;
  id: string;
  caseId: string;
  caseTitle: string;
  workflow: string;
  workflowId: number | null;
  title: string;
  runId: string;
  state: 'Ready' | 'Running' | 'WaitingForPoints' | 'Paused' | 'Failed' | 'Review' | 'Cancelled' | 'Completed';
  step: number;
  stepLabel: string;
  message?: string;
  pending: boolean;
  points: number;
  defenseCount: number;
  analyzed: number;
  selection?: { selectedFacts: string[]; review?: string; excludedDefenses?: string[]; excludedRequests?: string[] };
};

export const executionEvent = 'workflow-execution-changed';
export const reviewEvent = 'workflow-review-edited';
export const watching = (run?: WorkflowExecution | null) => !!run &&
  (run.pending || (run.state === 'Review' && !!run.report) || ['Running', 'WaitingForPoints', 'Paused', 'Failed'].includes(run.state));

export const executionLabels: Record<WorkflowExecution['state'], string> = {
  Ready: 'جاهز', Running: 'جارٍ التشغيل', WaitingForPoints: 'بانتظار الشحن', Paused: 'متوقف مؤقتًا',
  Failed: 'تعذّر الإكمال', Review: 'مطلوب مراجعتك', Cancelled: 'أُلغي التشغيل', Completed: 'المسودة جاهزة',
};

type Options = {
  owner?: string;
  caseId?: string;
  route: string;
  runId?: string | number | null;
  selectedFacts: string[];
  factsReady: boolean;
  setSelectedFacts: (facts: string[]) => void;
  restoreExclusions?: (value: { defenses: string[]; requests: string[] }) => void;
  exclusions?: { defenses: string[]; requests: string[] };
  refresh: () => void;
};

export function useServerWorkflow(options: Options) {
  const { owner, caseId, route, runId, selectedFacts, factsReady } = options;
  const path = owner && caseId && runId != null ? '/workflow-executions/' + [caseId, route, runId].join('/') : '';
  const key = 'mohamy_clarify_facts_' + owner + '_' + runId + '_' + caseId + '_' + route;
  const latest = useRef(options);
  latest.current = options;
  const [response, setResponse] = useState<{ key: string; run: WorkflowExecution | null }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [edits, setEdits] = useState(0);
  const savedEdits = useRef(0);
  const initialized = useRef('');
  const run = response?.key === key ? response.run : null;
  const active = watching(run);
  const loading = !!path && response?.key !== key;
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!path) return;
    setError(false);
    let cancelled = false;
    let timer: number;
    const load = async () => {
      try {
        const { data } = await api.get<{ data: WorkflowExecution | null }>(path);
        if (cancelled) return;
        const next = data.data;
        setError(false);
        if (initialized.current !== key) {
          const saved = pendingSelection(key) ?? next?.selection;
          if (saved) {
            lastReview.current = saved.review ? {key, value:saved.review} : null;
            try {
              if (saved.review) localStorage.setItem(key, saved.review);
              else localStorage.removeItem(key);
            } catch { /* tab fallback */ }
          }
        }
        if (active && !watching(next)) {
          latest.current.refresh();
          notifyPointChange();
          window.dispatchEvent(new Event(executionEvent));
        }
        setResponse({ key, run: next });
        if (!watching(next)) return;
      } catch {
        if (cancelled) return;
        setError(true);
      }
      timer = window.setTimeout(load, 4000);
    };
    void load();
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener(executionEvent, onFocus);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(executionEvent, onFocus);
    };
  }, [path, key, active, revision, refresh]);

  const saved = useRef('');
  const email = useRef(false);
  useEffect(() => {
    const update = (e: Event) => { email.current = (e as CustomEvent<boolean>).detail; };
    window.addEventListener('workflow-email', update);
    return () => window.removeEventListener('workflow-email', update);
  }, []);
  const exclusions = JSON.stringify(options.exclusions);
  const [sync, setSync] = useState<{ key: string; state: 'pending' | 'saved' | 'failed' | 'volatile' }>();
  const [retryId, retry] = useReducer(n => n + 1, 0);
  const lastReview = useRef<{key: string; value: string} | null>(null);
  const submitting = useRef(false);
  const payload = useCallback((): DraftSelection => {
    const { selectedFacts, exclusions } = latest.current;
    let review = lastReview.current?.key === key ? lastReview.current.value : null;
    try { review ??= localStorage.getItem(key); } catch { /* tab fallback */ }
    return { selectedFacts, review, email: email.current, excludedDefenses: exclusions?.defenses, excludedRequests: exclusions?.requests };
  }, [key]);

  const flush = useCallback(() => drainSelection(key, async draft => {
    const {data} = await api.post<{data: WorkflowExecution}>(path, draft);
    const row = data.data;
    const accepted = row?.selection;
    if (!accepted || JSON.stringify(accepted.selectedFacts) !== JSON.stringify(draft.selectedFacts) ||
      (accepted.review ?? null) !== draft.review ||
      JSON.stringify(accepted.excludedDefenses ?? []) !== JSON.stringify(draft.excludedDefenses ?? []) ||
      JSON.stringify(accepted.excludedRequests ?? []) !== JSON.stringify(draft.excludedRequests ?? [])) {
      throw new Error('Selection changed');
    }
    setResponse(prev => prev?.key === key && !watching(prev.run) ? { key, run: row } : prev);
  }), [key, path]);

  useLayoutEffect(() => {
    if (!path || loading || !factsReady) return;
    if (initialized.current !== key) {
      initialized.current = key;
      savedEdits.current = edits;
      const pending = pendingSelection(key);
      const selection = pending ?? run?.selection;
      const facts = selection?.selectedFacts;
      const prior = selection && options.exclusions ? {
        defenses: selection.excludedDefenses ?? [], requests: selection.excludedRequests ?? [],
      } : undefined;
      if (prior) latest.current.restoreExclusions?.(prior);
      saved.current = JSON.stringify(facts ?? selectedFacts) + (prior ? JSON.stringify(prior) : exclusions);
      if (facts) latest.current.setSelectedFacts(facts);
      if (pending) setSync({key, state: 'pending'});
      return;
    }
    if (active || run?.report || run?.state === 'Completed') return;
    const fingerprint = JSON.stringify(selectedFacts) + exclusions;
    if (savedEdits.current === edits && saved.current === fingerprint) return;
    saved.current = fingerprint;
    savedEdits.current = edits;
    const durable = stageSelection(key, payload());
    setSync({key, state: durable ? 'pending' : 'volatile'});
  }, [active, edits, exclusions, factsReady, key, loading, options.exclusions, path, payload, run, selectedFacts]);

  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.key === key) {
        lastReview.current = detail;
        setEdits(value => value + 1);
      }
    };
    const online = () => retry();
    const leave = () => { if (path && !submitting.current && !active && !loading && pendingSelection(key)) void flush(); };
    const warn = (event: BeforeUnloadEvent) => {
      if (sync?.key === key && sync.state === 'volatile' && pendingSelection(key)) event.preventDefault();
    };
    window.addEventListener(reviewEvent, changed);
    window.addEventListener('online', online);
    window.addEventListener('focus', online);
    window.addEventListener('pagehide', leave);
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener(reviewEvent, changed);
      window.removeEventListener('online', online);
      window.removeEventListener('focus', online);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', warn);
    };
  }, [active, flush, key, loading, path, sync]);

  useEffect(() => {
    if (!path || active || loading) return;
    return registerUnsavedWork({ durable: true, save: flush, isDirty: () => pendingSelection(key) !== null });
  }, [active, flush, key, loading, path]);

  useEffect(() => () => {
    if (path && initialized.current === key && !submitting.current && pendingSelection(key)) void flush();
    if (initialized.current === key) initialized.current = '';
  }, [key, path, flush]);

  useEffect(() => {
    if (!path || loading || active || busy || !factsReady || run?.report || run?.state === 'Completed') return;
    if (!pendingSelection(key)) return;
    let stopped = false;
    let delay = 2500;
    const send = async () => {
      const ok = await flush();
      if (stopped) return;
      setSync(prev => ({ key, state: ok ? 'saved' : prev?.state === 'volatile' ? 'volatile' : 'failed' }));
      if (!ok) {
        timer = window.setTimeout(send, delay);
        delay = Math.min(30000, delay * 2);
      }
    };
    let timer = window.setTimeout(send, 350);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [active, busy, edits, exclusions, factsReady, key, loading, path, flush, retryId, run?.state, run?.report, selectedFacts]);

  const submit = async (action?: 'pause' | 'resume' | 'cancel' | 'decisions', answers?: ReviewDecision[]) => {
    if (!path || submitting.current || busy) return;
    submitting.current = true;
    setBusy(true);
    try {
      if (!action && !(await flush())) {
        setSync({key, state: 'failed'});
        sileo.error({ title: 'احفظ اختيارات الوقائع قبل بدء التشغيل.' });
        return;
      }
      if (latest.current.owner !== owner || latest.current.runId !== runId || latest.current.caseId !== caseId || latest.current.route !== route) return;
      const { data } = await api.post<{ data: WorkflowExecution }>(
        action ? '/workflow-executions/' + run?.id + '/' + action : path + '?start=true',
        action ? answers ?? {} : payload());
      if (latest.current.caseId !== caseId || latest.current.runId !== runId || latest.current.route !== route) return;
      if (active && !watching(data.data)) latest.current.refresh();
      setResponse({ key, run: data.data });
      if (data.data.state === 'Completed' && action !== 'decisions') latest.current.refresh();
      window.dispatchEvent(new Event(executionEvent));
    } catch (error) {
      const message = (error as {response?: {data?: {message?: string}}}).response?.data?.message;
      sileo.error({ title: message || 'تعذّر تأكيد حالة التشغيل. راجع المسارات قبل المحاولة مجددًا.' });
      refresh();
    } finally { submitting.current = false; setBusy(false); }
  };

  return { selectionSync: sync?.key === key ? sync.state : undefined, retrySelection: retry, run, loading, error, busy, active, refresh, submit, enabled: !!path };
}
