import { PointEstimate } from '@mohamy/shared-ui/pricing';
import ReviewList from './ReviewList';
import { reviewEvent } from '../../hooks/useServerWorkflow';
import { Check, PenLine, Plus, Play } from 'lucide-react';
import { OfficeButton } from '../office/OfficeUI';
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';
import { useDisclosure } from'@heroui/react';
import { isAxiosError } from 'axios';
import { IoReload, IoShieldCheckmarkOutline } from 'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import AddNewFact from'../forms/AddNewFact';
import FormModal from'../ui/form/FormModal';
import { AnalysisStageLayout } from './AnalysisStageLayout';
import { evaluateFactsGaps } from'../../services/clarifyFacts/clarifyFactsApi';
import type { ClarifyFactsQuestion } from'../../services/clarifyFacts/clarifyFactsApi';
import thunkGetSingleCase from '../../redux/cases/thunk/thunkGetSingleCase';
import api from '../../APIs/api';
import { FACT_CLARIFICATIONS_LABEL, parseCaseFacts } from './analysisFacts';
import { getWorkflowCatalogItem } from '../../pages/cases/subPagesCases/analysis/workflowCatalog';

type AnswerMap = Record<number, { selected: string; custom?: string }>;

const answerText = (answer: AnswerMap[number] | undefined) =>
 answer?.selected === '__custom__' ? answer.custom?.trim() ?? '' : answer?.selected ?? '';

const normalizeReviewFact = (fact: string) => fact.trim().replace(/\s+/g, ' ');

function ClarificationChoice({ label, groupName, selected, onSelect, customInputId }: {
 label: string;
 groupName: string;
 selected: boolean;
 onSelect: () => void;
 customInputId?: string;
}) {
 return <label className="office-clarify-choice">
   <input
     className="sr-only"
     type="radio"
     name={groupName}
     checked={selected}
     onChange={onSelect}
     onClick={event => {
       if (customInputId && event.detail > 0) {
         requestAnimationFrame(() => document.getElementById(customInputId)?.focus());
       }
     }}
   />
   <span className="office-clarify-mark" aria-hidden>
     {selected ? <Check size={13} strokeWidth={2.5} /> : customInputId ? <PenLine size={12} /> : null}
   </span>
   <span>{label}</span>
 </label>;
}

type ClarifyPersistedState = {
 done: boolean;
 skipped: boolean;
 count: number;
 questions: ClarifyFactsQuestion[];
 answers: AnswerMap;
 reviewedFacts?: string[] | null;
};

type AnalysisFactsSelectionStepProps = {
 title?: string;
 facts: string[];
 setFacts: React.Dispatch<React.SetStateAction<string[]>>;
 selectedFacts: string[];
 setSelectedFacts: React.Dispatch<React.SetStateAction<string[]>>;
 metricLabel?: string;
 sidebarDescription: string;
 startLabel: string;
 continueLabel?: string;
 onStart: () => void;
 isStarting?: boolean;
 startingLabel?: string;
 caseId?: string; // We need caseId for the ClarifyFacts API
 onRunAll?: () => void;
 isAutoRunning?: boolean;
 outputs?: object;
 pendingDefenses?: number;
 reviewed?: boolean;
 readOnly?: boolean;
 startError?: string | null;
};

function formatFactCount(count: number) {
 if (count === 1) return 'واقعة واحدة';
 if (count === 2) return 'واقعتان';
 return `${count.toLocaleString('ar-EG')} ${count >= 3 && count <= 10 ? 'وقائع' : 'واقعة'}`;
}

const AnalysisFactsSelectionStep = ({
 title = 'مراجعة الوقائع',
 facts,
 setFacts,
 selectedFacts: inputs,
 setSelectedFacts,
 metricLabel = 'الوقائع المختارة',
 sidebarDescription,
 startLabel,
 continueLabel,
 onStart,
 isStarting = false,
 startingLabel = 'جارٍ تجهيز المرحلة...',
 caseId,
 onRunAll,
 isAutoRunning = false,
 outputs, pendingDefenses, reviewed,
 readOnly = false,
 startError,
}: AnalysisFactsSelectionStepProps) => {
 const dispatch = useAppDispatch();
 const selectedFacts = useMemo(() => inputs.filter(item => facts.includes(item)), [inputs, facts]);
 const hasFacts = facts.length > 0;
 const selectedSet = useMemo(() => new Set(selectedFacts), [selectedFacts]);
 const clarifyHeadingId = useId();
 const reviewStatusId = useId();
 const runAllTitleId = useId();
 const location = useLocation();
 const { isOpen, onOpen, onClose, onOpenChange } = useDisclosure();
 const workflowStorageScope = useMemo(() => {
 const parts = location.pathname.split('/').filter(Boolean);
 const workflowRoute = parts[parts.indexOf('document-selection') + 1] ?? 'case';
 return workflowRoute;
 }, [location.pathname]);
 const balance = useAppSelector(state => state.subscription?.aiPointBalance?.available);
 const owner = useAppSelector(state => state.auth.user?.userId);
 const currentRun = useAppSelector(state => state.aiJobs.activeRunId);
 const clarifyStorageKey = caseId && owner ? `mohamy_clarify_facts_${owner}_${currentRun ?? "new"}_${caseId}_${workflowStorageScope}` : null;
 const nextStepLabel = getWorkflowCatalogItem(workflowStorageScope)?.stepLabels[1] ?? startLabel;

 // ── Pre-flight clarification state ──
 const [clarifyQuestions, setClarifyQuestions] = useState<ClarifyFactsQuestion[]>([]);
 const [clarifyAnswers, setClarifyAnswers] = useState<AnswerMap>({});
 const [reviewedFacts, setReviewedFacts] = useState<string[] | null>(null);
 const [isClarifyLoading, setIsClarifyLoading] = useState(false);
 const [factsSync, setFactsSync] = useState<'current' | 'outdated' | 'refreshing' | 'failed'>('current');
 const factsNeedRefresh = factsSync !== 'current';
 const [isFactSaving, setIsFactSaving] = useState(false);
 const [factSaveError, setFactSaveError] = useState<string | null>(null);
 const factSaveInProgress = useRef(false);
 const factsContentRef = useRef<HTMLDivElement>(null);
 const refreshFactsRef = useRef<HTMLButtonElement>(null);
 const reviewButtonRef = useRef<HTMLButtonElement>(null);
 const clarifyHeadingRef = useRef<HTMLHeadingElement>(null);
 const confirmButtonRef = useRef<HTMLButtonElement>(null);
 const nextButtonRef = useRef<HTMLButtonElement>(null);
 const runAllButtonRef = useRef<HTMLButtonElement>(null);
 const runAllHeadingRef = useRef<HTMLHeadingElement>(null);
 const pendingFocus = useRef<RefObject<HTMLElement | null> | null>(null);
 const [email, setEmail] = useState(false);
 const [runAllSelection, setRunAllSelection] = useState<string[]>();
 
 const [clarifyState, setClarifyState] = useState<Pick<ClarifyPersistedState, 'done' | 'skipped' | 'count'>>(() => {
 if (!clarifyStorageKey) return { done: false, skipped: false, count: 0 };
 try {
 const saved = localStorage.getItem(clarifyStorageKey);
 if (saved) {
 const parsed = JSON.parse(saved) as Partial<ClarifyPersistedState>;
 return { done: Boolean(parsed.done), skipped: Boolean(parsed.skipped), count: parsed.count ?? 0 };
 }
 } catch { /* ignore */ }
 return { done: false, skipped: false, count: 0 };
 });
 const [clarifyError, setClarifyError] = useState<string | null>(null);

 useEffect(() => {
 if (!clarifyStorageKey) return;
 try {
 const saved = localStorage.getItem(clarifyStorageKey);
 if (!saved) {
 setClarifyState({ done: false, skipped: false, count: 0 });
 setClarifyQuestions([]);
 setClarifyAnswers({});
 setReviewedFacts(null);
 return;
 }
 const parsed = JSON.parse(saved) as Partial<ClarifyPersistedState>;
 setClarifyState({ done: Boolean(parsed.done), skipped: Boolean(parsed.skipped), count: parsed.count ?? 0 });
 setClarifyQuestions(Array.isArray(parsed.questions) ? parsed.questions : []);
 setClarifyAnswers(parsed.answers ?? {});
 setReviewedFacts(Array.isArray(parsed.reviewedFacts) && parsed.reviewedFacts.every(fact => typeof fact === 'string')
   ? parsed.reviewedFacts : null);
 } catch {
 setClarifyState({ done: false, skipped: false, count: 0 });
 setClarifyQuestions([]);
 setClarifyAnswers({});
 setReviewedFacts(null);
 }
 }, [clarifyStorageKey]);

 const persistClarifyState = (
 state: Pick<ClarifyPersistedState, 'done' | 'skipped' | 'count'>,
 questions = clarifyQuestions,
 answers = clarifyAnswers,
 selection = reviewedFacts,
 ) => {
 if (!clarifyStorageKey) return;
 const value = JSON.stringify({ ...state, questions, answers, reviewedFacts: selection });
 window.dispatchEvent(new CustomEvent(reviewEvent, { detail: { key: clarifyStorageKey, value } }));
 try {
 localStorage.setItem(clarifyStorageKey, value);
 } catch { /* The active review remains available when browser storage is unavailable. */ }
 };

 const markClarifyDone = (skipped: boolean, count: number, selection = selectedFacts) => {
 pendingFocus.current = nextButtonRef;
 const newState = { done: true, skipped, count };
 setClarifyState(newState);
 setReviewedFacts(selection);
 persistClarifyState(newState, clarifyQuestions, clarifyAnswers, selection);
 };
 
 const resetClarifyState = () => {
 const newState = { done: false, skipped: false, count: 0 };
 setClarifyState(newState);
 setClarifyQuestions([]);
 setClarifyAnswers({});
 setReviewedFacts(null);
 persistClarifyState(newState, [], {}, null);
 };

 const toggleFact = (fact: string) => {
 setSelectedFacts((prev) => (
 prev.includes(fact)
 ? prev.filter((item) => item !== fact)
 : [...prev, fact]
 ));
 };

 const openFactEditor = () => {
 setRunAllSelection(undefined);
 setFactSaveError(null);
 onOpen();
 };

 const addFact = async (fact: string) => {
 if (factSaveInProgress.current) return;
 factSaveInProgress.current = true;
 setIsFactSaving(true);
 setFactSaveError(null);

 try {
 if (caseId) await api.post(`/Case/${caseId}/facts`, { facts: fact });

 const additions = parseCaseFacts(fact);
 setFacts(previous => [...new Set([...previous, ...additions])]);
 setSelectedFacts(previous => [...new Set([...previous, ...additions])]);
 resetClarifyState();
 setClarifyError(null);
 if (!hasFacts) pendingFocus.current = hasAlreadyProceededInWorkflow ? nextButtonRef : reviewButtonRef;
 onClose();
 if (caseId) void dispatch(thunkGetSingleCase({ id: caseId }));
 } catch {
 setFactSaveError('تعذّر حفظ الواقعة. النص موجود، جرّب الحفظ مرة تانية.');
 } finally {
 factSaveInProgress.current = false;
 setIsFactSaving(false);
 }
 };

 // ── Pre-flight logic ──
 const handleEvaluateClarify = async () => {
 if (!selectedFacts.length || isClarifyLoading || factsNeedRefresh) return;
 if (!caseId) {
 markClarifyDone(true, 0);
 return;
 }

 try {
 setIsClarifyLoading(true);
 setClarifyError(null);
 const questions = await evaluateFactsGaps(caseId, selectedFacts, workflowStorageScope);
 const newState = { done: questions.length === 0, skipped: false, count: 0 };
 pendingFocus.current = newState.done ? nextButtonRef : clarifyHeadingRef;
 setClarifyQuestions(questions);
 setClarifyAnswers({});
 setClarifyState(newState);
 setReviewedFacts(selectedFacts);
 persistClarifyState(newState, questions, {}, selectedFacts);
 } catch (error) {
 if (isAxiosError(error) && error.response?.status === 409) {
   pendingFocus.current = refreshFactsRef;
   setFactsSync('outdated');
 } else {
   pendingFocus.current = reviewButtonRef;
   setClarifyError('تعذّر مراجعة الوقائع. اضغط لإعادة المحاولة.');
 }
 } finally {
 setIsClarifyLoading(false);
 }
 };

 const refreshFacts = async () => {
 if (!caseId || factsSync === 'refreshing') return;
 setFactsSync('refreshing');
 const refresh = await dispatch(thunkGetSingleCase({ id: caseId, keepCurrentOnFailure: true }));
 if (thunkGetSingleCase.fulfilled.match(refresh) && String(refresh.payload?.id) === caseId) {
   pendingFocus.current = factsContentRef;
   setClarifyError(null);
   setFactsSync('current');
 } else {
   pendingFocus.current = refreshFactsRef;
   setFactsSync('failed');
 }
 };

 const handleClarifySelect = (qIndex: number, option: string) => {
 setClarifyAnswers((prev) => {
 const next = {
 ...prev,
 [qIndex]: { ...prev[qIndex], selected: option },
 };
 persistClarifyState(clarifyState, clarifyQuestions, next);
 return next;
 });
 };

 const handleClarifyCustomChange = (qIndex: number, text: string) => {
 setClarifyAnswers((prev) => {
 const next = {
 ...prev,
 [qIndex]: { selected:'__custom__', custom: text },
 };
 persistClarifyState(clarifyState, clarifyQuestions, next);
 return next;
 });
 };

 const answeredCount = clarifyQuestions.filter((_, index) => answerText(clarifyAnswers[index])).length;
 const normalizedSelection = selectedFacts.map(normalizeReviewFact);
 const reviewMatchesSelection = reviewedFacts === null || (reviewedFacts.length === selectedFacts.length
   && reviewedFacts.every(fact => normalizedSelection.includes(normalizeReviewFact(fact))));
 const canConfirmClarifications = reviewMatchesSelection && selectedFacts.length > 0 && clarifyQuestions.length > 0
   && answeredCount === clarifyQuestions.length && !factsNeedRefresh;

 const handleClarifyConfirm = () => {
 if (!canConfirmClarifications) return;
 const lines = clarifyQuestions.flatMap((q, idx) => {
   const answer = normalizeReviewFact(answerText(clarifyAnswers[idx]));
   return answer ? [q.field ? q.field + ': ' + answer : normalizeReviewFact(q.questionText) + ' — إجابة المحامي: ' + answer] : [];
 });
 setSelectedFacts([...selectedFacts, FACT_CLARIFICATIONS_LABEL + '\n' + lines.join('\n')]);
 markClarifyDone(false, lines.length);
 };

 const hasAlreadyProceededInWorkflow = continueLabel && continueLabel !== startLabel;
 const canProceed = !factsNeedRefresh && (!caseId || hasAlreadyProceededInWorkflow || (reviewMatchesSelection && (clarifyState.done && !clarifyState.skipped)));
 const showClarifyQuestions = !readOnly && (reviewMatchesSelection || selectedFacts.length === 0)
   && clarifyQuestions.length > 0 && !clarifyState.done;
 const showPreviousAnswers = !readOnly && !factsNeedRefresh && !reviewMatchesSelection && answeredCount > 0
   && !clarifyState.done && (!hasFacts || !showClarifyQuestions);
 const previousReviewedFacts = showPreviousAnswers && reviewedFacts?.map(reviewed =>
   facts.find(fact => normalizeReviewFact(fact) === normalizeReviewFact(reviewed)));
 const resumableReviewedFacts = previousReviewedFacts && previousReviewedFacts.every((fact): fact is string => fact !== undefined)
   ? previousReviewedFacts : null;
 const hasNote = inputs.length > selectedFacts.length;
 const showReviewStatus = reviewMatchesSelection && clarifyState.done && !hasAlreadyProceededInWorkflow && selectedFacts.length > 0;
 const canStartWorkflow = !readOnly && canProceed && selectedFacts.length > 0
   && !isStarting && !isAutoRunning && !isClarifyLoading && !isFactSaving;
 const showRunAllConfirm = Boolean(onRunAll) && canStartWorkflow && runAllSelection === selectedFacts;

 useEffect(() => {
   const target = pendingFocus.current?.current;
   if (!target || (target instanceof HTMLButtonElement && target.disabled)) return;
   pendingFocus.current = null;
   target.focus({ preventScroll: true });
   target.scrollIntoView({ block: 'nearest' });
 }, [hasFacts, canProceed, showClarifyQuestions, isClarifyLoading, showRunAllConfirm, factsSync]);

 const handleRunAllClick = () => {
   if (!canStartWorkflow) return;
   pendingFocus.current = runAllHeadingRef;
   setRunAllSelection(selectedFacts);
 };

 const handleRunAllConfirm = () => {
   if (!showRunAllConfirm) return;
   setRunAllSelection(undefined);
   onRunAll?.();
 };

 const handleRunAllCancel = () => {
   pendingFocus.current = runAllButtonRef;
   setRunAllSelection(undefined);
 };

 return (
 <AnalysisStageLayout factsReview
 title={title === 'مراجعة الوقائع' && hasFacts && !readOnly ? 'اختَر الوقائع' : title}
 actions={hasFacts && !readOnly && !hasAlreadyProceededInWorkflow && <OfficeButton secondary icon={Plus} onClick={openFactEditor}
   disabled={isClarifyLoading || factsNeedRefresh}>إضافة واقعة</OfficeButton>}
 sidebar={hasFacts && (
 <div className="office-before-next">
 <div className="review-summary" role="status">
   <h3>{metricLabel}</h3>
   <strong>{formatFactCount(selectedFacts.length)}</strong>
   {selectedFacts.length < facts.length && <p>المستبعدة · {formatFactCount(facts.length - selectedFacts.length)}</p>}
 </div>
 {!readOnly && !canProceed && !showClarifyQuestions && !factsNeedRefresh && (
 <div className="office-fact-check">
 <p>هنفحص التفاصيل الناقصة قبل {nextStepLabel}.</p>
 <OfficeButton ref={reviewButtonRef}
 title="مراجعة اكتمال الوقائع بنقطة واحدة"
 onClick={handleEvaluateClarify}
 disabled={isClarifyLoading || selectedFacts.length === 0}
 secondary={Boolean(clarifyError)}
 aria-busy={isClarifyLoading || undefined}
 >
 {isClarifyLoading && <IoReload className="motion-safe:animate-spin" aria-hidden/>}
 {clarifyError ? 'إعادة المحاولة' : isClarifyLoading ? 'جارٍ مراجعة الوقائع…' : 'راجع الاختيار · نقطة واحدة'}
 </OfficeButton>

 {isClarifyLoading && <p className="office-clarify-progress" role="status">جارٍ تجهيز أسئلة التوضيح.</p>}

 {clarifyError && (
 <p role="alert" className="text-xs text-center text-[var(--danger-text)] font-medium">
 {clarifyError}
 </p>
 )}

</div>
 )}
 {showClarifyQuestions && <p>أجب عن أسئلة التوضيح أو تخطّها للمتابعة.</p>}
 {showReviewStatus && !hasNote && clarifyState.count > 0 && !clarifyState.skipped &&
   <button type="button" className="office-link" onClick={resetClarifyState}>مراجعة الاختيار مجددًا</button>}
 {showReviewStatus && (
 <p id={reviewStatusId} className="office-fact-review-status" role="status">
 <IoShieldCheckmarkOutline size={18} aria-hidden />
 <span>
 {clarifyState.skipped
 ?'تم تخطي الأسئلة'
 : clarifyState.count > 0 && !hasNote ? 'لم تُنقل التوضيحات لهذه النسخة. أعد مراجعة الاختيار عند الحاجة.'
 : clarifyState.count === 0
 ?'لم يقترح المساعد أسئلة إضافية'
 :'أُضيفت الإجابات لهذه النسخة فقط. وقائع القضية الأصلية كما هي.'}
 </span>
 </p>
 )}

 {!readOnly && canProceed && <PointEstimate route={workflowStorageScope} outputs={outputs}
   pendingDefenses={pendingDefenses} reviewed={reviewed} balance={balance}/>}
 {!readOnly && canProceed && !showRunAllConfirm && <OfficeButton ref={nextButtonRef} className="office-stage-action"
 aria-describedby={showReviewStatus ? reviewStatusId : undefined}
 onClick={onStart} disabled={!canStartWorkflow}>
 {isStarting ? startingLabel : (continueLabel ?? startLabel)}
 </OfficeButton>}
 {startError && <p role="alert" className="text-sm text-[var(--danger-text)]">{startError}</p>}


 {!readOnly && canProceed && onRunAll && !showRunAllConfirm && (
 <button ref={runAllButtonRef} className="office-run-all" type="button" onClick={handleRunAllClick} disabled={!canStartWorkflow}>
 <Play size={14} strokeWidth={1.65} aria-hidden/>تشغيل المسار كاملًا
 </button>
 )}

 {showRunAllConfirm && (
 <section className="office-run-confirmation" aria-labelledby={runAllTitleId}>
   <h3 id={runAllTitleId} ref={runAllHeadingRef} tabIndex={-1}>تشغيل المسار كاملًا</h3>
   <p>بعد تأكيد بدء التشغيل على الخادم، يمكنك إغلاق المتصفح أو الجهاز. تُخصم نقطة لكل خطوة توليد ناجحة{workflowStorageScope === 'defense-memo' ? ' ونقطة لكل دفع يتم تحليله تلقائيًا' : ''}. يتوقف التشغيل عند نفاد الرصيد ويستأنف تلقائيًا بعد الشحن.</p>
   <p>تُراجع الوقائع والطلبات قبل الصياغة النهائية بنقطة عند نجاح الفحص. إذا ظهر تعارض، ينتظر المسار إجابتك ثم يكمل تلقائيًا. التجميع المحلي والحفظ والتنزيل مجانًا.</p>
   <label className="flex gap-2 items-center"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} />أرسل لي بريدًا عند الانتهاء دون تفاصيل القضية</label>
   <div className="office-save-actions">
     <OfficeButton onClick={() => { window.dispatchEvent(new CustomEvent('workflow-email', {detail: email})); handleRunAllConfirm(); }}>تأكيد التشغيل</OfficeButton>
     <OfficeButton secondary onClick={handleRunAllCancel}>إلغاء</OfficeButton>
   </div>
 </section>
 )}

 {!readOnly && selectedFacts.length === 0 && !isStarting && (
 <p className="text-xs text-center text-[var(--danger-text)] font-medium">
 اختر واقعة واحدة على الأقل للمتابعة.
 </p>
 )}
 </div>
 )}
 >
 <div className="office-facts-content" ref={factsContentRef} tabIndex={-1}>
 {factsNeedRefresh && (
 <div className="office-facts-refresh">
   <p role={factsSync === 'refreshing' ? 'status' : 'alert'}>
     {factsSync === 'refreshing' ? 'جارٍ تحميل أحدث الوقائع…'
       : factsSync === 'failed' ? 'تعذّر تحميل أحدث الوقائع. جرّب التحديث مرة تانية.'
         : 'الوقائع اتحدّثت. حمّل أحدث نسخة علشان تراجعها هنا.'}
   </p>
   <OfficeButton ref={refreshFactsRef} secondary onClick={() => void refreshFacts()} disabled={factsSync === 'refreshing'}>
     تحديث الوقائع
   </OfficeButton>
 </div>
 )}
 {hasFacts ? (
 <>
 {!!hasAlreadyProceededInWorkflow && !readOnly && <p className="office-facts-intro">الوقائع ثابتة بعد بدء التوليد. لتغيير الاختيار ابدأ نسخة جديدة.</p>}
 {(readOnly || title !== 'مراجعة الوقائع') && (
   <p className="office-facts-intro">{readOnly ? 'الوقائع في هذه النسخة للعرض فقط.' : sidebarDescription}</p>
 )}
 <ReviewList key={`${clarifyStorageKey}-${facts.length}`} items={facts} column="الوقائع"
   searchLabel="ابحث في الوقائع" selectedLabel="المختارة" excludedLabel="المستبعدة"
   isSelected={fact => selectedSet.has(fact)} searchText={(fact, index) => `${index + 1} ${fact}`}>
   {(fact, idx) => {
     const isSelected = selectedSet.has(fact);
     return (
       <button type="button" key={`${fact}-${idx}`} className="office-fact review-row" aria-pressed={isSelected}
         disabled={readOnly || !!hasAlreadyProceededInWorkflow || isClarifyLoading || factsSync === 'refreshing'} onClick={() => toggleFact(fact)}>
         <span><span className="sr-only">الواقعة </span>{(idx + 1).toLocaleString('ar-EG')}</span>
         <span>{fact}</span>
         <span className="inclusion-status" aria-hidden><span className="review-switch" data-included={isSelected} />{isSelected ? "مُدرجة" : "مستبعدة"}</span>
       </button>
     );
   }}
 </ReviewList>

 {showClarifyQuestions && (
 <section className="office-clarify-questions office-reference-fields" aria-labelledby={clarifyHeadingId}>
   <header className="office-clarify-heading">
     <h3 id={clarifyHeadingId} ref={clarifyHeadingRef} tabIndex={-1}>أسئلة توضيح الوقائع</h3>
     <p className="office-clarify-progress" role="status">
       {answeredCount.toLocaleString('ar-EG')} من {clarifyQuestions.length.toLocaleString('ar-EG')} إجابة مكتملة
     </p>
   </header>
   <p>جاوب على اللي تعرفه فقط. تقدر تسيب أي سؤال وتأكد باقي الإجابات لهذه النسخة.</p>
   {clarifyQuestions.map((question, index) => {
     const answer = clarifyAnswers[index];
     const isCustom = answer?.selected === '__custom__';
     const groupName = `${clarifyHeadingId}-question-${index}`;
     const customInputId = `${groupName}-answer`;
     return <fieldset key={index} className="office-clarify-question">
       <legend>{question.questionText}</legend>
       <div className="office-clarify-options">
         {Array.from(new Set([...question.suggestedOptions, "غير معلوم"])).map((option, optionIndex) => <ClarificationChoice
           key={optionIndex} label={option} groupName={groupName} selected={answer?.selected === option}
           onSelect={() => handleClarifySelect(index, option)} />)}
         <ClarificationChoice
           label="اكتب إجابة" groupName={groupName} selected={isCustom} customInputId={customInputId}
           onSelect={() => handleClarifySelect(index, '__custom__')} />
         {isCustom && <label className="office-field">
           نص الإجابة
           <textarea maxLength={2000} id={customInputId} rows={2} value={answer.custom ?? ''} onChange={event => handleClarifyCustomChange(index, event.target.value)} />
         </label>}
       </div>
     </fieldset>;
   })}
   {selectedFacts.length === 0 && <p className="office-clarify-progress">اختَر واقعة علشان تحفظ التوضيحات.</p>}
   <div className="office-clarify-actions">
     <OfficeButton ref={confirmButtonRef} disabled={!canConfirmClarifications} onClick={() => void handleClarifyConfirm()}>
       تأكيد التوضيحات
     </OfficeButton>
     <small>جاوب كل سؤال أو اختَر «غير معلوم» حتى لا تُفترض معلومة. كتابة إجابة متاحة دائمًا.</small>
   </div>
 </section>
 )}
 </>
 ) : (
 <div className="office-facts-empty">
   <p>{readOnly ? 'لا توجد وقائع محفوظة في هذه النسخة.' : 'مفيش وقائع محفوظة في القضية دي. أضف أول واقعة علشان تبدأ المراجعة.'}</p>
   {!readOnly && <OfficeButton icon={Plus} onClick={openFactEditor} disabled={factsNeedRefresh}>إضافة واقعة</OfficeButton>}
 </div>
 )}

 {showPreviousAnswers && (
 <section className="office-facts-refresh">
   <h3>إجاباتك السابقة</h3>
   <dl>
     {clarifyQuestions.map((question, index) => {
       const answer = answerText(clarifyAnswers[index]);
       return answer && <div key={index}><dt>{question.questionText}</dt><dd>{answer}</dd></div>;
     })}
   </dl>
   {resumableReviewedFacts && <OfficeButton secondary onClick={() => {
     pendingFocus.current = clarifyHeadingRef;
     setSelectedFacts(resumableReviewedFacts);
   }}>الرجوع للاختيار اللي راجعته</OfficeButton>}
 </section>
 )}
 </div>

 <FormModal isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={!isFactSaving} appearance="office" title="إضافة واقعة جديدة">
 <AddNewFact onAdd={addFact} onClose={onClose} isSaving={isFactSaving} saveError={factSaveError} />
 </FormModal>
 </AnalysisStageLayout>
 );
};

export default AnalysisFactsSelectionStep;
