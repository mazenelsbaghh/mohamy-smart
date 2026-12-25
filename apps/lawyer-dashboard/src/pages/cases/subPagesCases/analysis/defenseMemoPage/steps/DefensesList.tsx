import { useUnsavedWork } from '../../../../../../hooks/useUnsavedWork';
import DefenseAnalysisText from './DefenseAnalysisText';
import { defenseStrengthLabels } from '../../workflowSnapshotFields';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from"react";
import { IoArrowBackOutline, IoSparklesOutline, IoTrashOutline } from"react-icons/io5";
import { ArrowUp, ChevronLeft, Plus } from 'lucide-react';
import MemoInclusionControl from './MemoInclusionControl';
import { listMemoDefenses, type FinalRequirementsDefenseSelection, type MemoDefense } from '../memoDefenses';
import { useDisclosure } from"@heroui/react";
import FormModal from'../../../../../../components/ui/form/FormModal';
import { sileo } from"sileo";
import { parseWorkflowJobResult } from"@mohamy/shared-utils";
import { useAppDispatch, useAppSelector } from"../../../../../../hooks/reduxHooks";
import NotFoundImage from"../../../../../../components/notFound/NotFoundImage";
import ConfirmDialog from'../../../../../../components/common/ConfirmDialog';
import ParallelDefenseProgress from '../../../../../../components/analysisWorkflow/ParallelDefenseProgress';

import {
 addDefense,
 deleteDefense,
 hydrateStep,
 thunkCreateDefense,
 thunkDeleteDefense,
 thunkGetDefenseAnalysis,
 thunkUpdateDefenseTitle,
 updateDefenseTitle,
} from'../../../../../../redux/analysis/smartAnalysisSlice';
import thunkCancelAiJob from'../../../../../../redux/aiJobs/thunk/thunkCancelAiJob';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import thunkSubmitParallelDefenseAnalyses from'../../../../../../redux/aiJobs/thunk/thunkSubmitParallelDefenseAnalyses';
import { clearDefenseAnalysisJobs, readAiJobSubmission } from'../../../../../../redux/aiJobs/aiJobsSlice';
import { isActiveAiJob } from '../../../../../../redux/aiJobs/workflowJobMetadata';
import {
  startParallelDefenseTracking,
} from'../../../../../../redux/analysis/smartAnalysisSlice';
import type { ParallelDefenseTracking } from'../../../../../../redux/analysis/smartAnalysisSlice';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageBanner,
} from"../../../../../../components/analysisWorkflow/UnifiedStepShell";
import { normalizeCaseSearchText } from '../../../../caseSearch';
import { ReviewColumns, reviewSearchThreshold } from '../../../../../../components/analysisWorkflow/ReviewList';
import { OfficeBackToList, OfficeButton, OfficeSearch } from '../../../../../../components/office/OfficeUI';
import { useOfficeSectionNavigation } from '../../../../../../components/office/useOfficeSectionNavigation';
import { AiPointConfirmDialog } from '../../../../../../components/aiPoints';
import type { AiRepeatIntent } from '../../../../../../redux/aiJobs/aiPointTypes';
import { AnalysisStepShell } from"../../../../../../components/analysisWorkflow/AnalysisStepShell";
import type { TDefense, TDefenseMemorandum } from"../../../../../../redux/shared/workflowTypes";

export type DefenseListView = {
 activeDefenseId: string;
 filter: string;
 titleDrafts: Record<string, string>;
 savingTitleId?: string;
};

type TDefensesList = {
 caseId: string;
 finalFacts: string;
 isCheckingDefenseBatch: boolean;
 goToRequests: () => void;
 onDefensesMutated?: () => Promise<void>;
 excludedIds: string[];
 selectedDefensesForRequests: FinalRequirementsDefenseSelection;
 onToggleDefense: (id: string) => void;
 view: DefenseListView;
 setView: Dispatch<SetStateAction<DefenseListView>>;
 readOnly: boolean;
};

type CompletedDefenseAnalysisPayload = {
 defenseId?: string;
 clientDefenseId?: string;
 memorandum?: TDefenseMemorandum;
 explanation?: TDefenseMemorandum;
 data?: {
 defenseId?: string;
 clientDefenseId?: string;
 memorandum?: TDefenseMemorandum;
 explanation?: TDefenseMemorandum;
 };
};

const defenseTypes = {
 Substantive: 'موضوعي',
 Formal: 'شكلي',
 Evidentiary: 'متعلق بالأدلة',
} as const;
type DefenseType = keyof typeof defenseTypes;

const getCompletedDefenseAnalysis = (resultJson: string | null | undefined) => {
 const parsed = parseWorkflowJobResult<CompletedDefenseAnalysisPayload>(resultJson);
 if (!parsed) return null;

 const defenseId = parsed.clientDefenseId ?? parsed.defenseId ?? parsed.data?.clientDefenseId ?? parsed.data?.defenseId;
 const memorandum = parsed.memorandum ?? parsed.explanation ?? parsed.data?.memorandum ?? parsed.data?.explanation;
 if (!defenseId || !memorandum) return null;

 return { defenseId, memorandum };
};

const DefensesList = ({ caseId, finalFacts, isCheckingDefenseBatch, goToRequests, onDefensesMutated, excludedIds, selectedDefensesForRequests, onToggleDefense,
 view, setView, readOnly }: TDefensesList) => {
 const balance = useAppSelector(state => state.subscription.aiPointBalance);
 const dispatch = useAppDispatch();
 const { loadingState, outputs, runId } = useAppSelector((state) => state.smartAnalysis);
 const loading = loadingState?.isGetting ?'pending' :'idle';
 const factAnalysis = outputs[1];
 const defenses = outputs[2];
 const explanationsCache = useMemo(() => (outputs[3] || {}) as Record<string, TDefenseMemorandum>, [outputs]);

 const finalRequirementsObj = outputs[4];
 const finalRequirements = finalRequirementsObj?.finalPrayers || null;
 const aiJobs = useAppSelector((state) => state.aiJobs);
 const currentJob = aiJobs.jobs['AnalysisDefense'];
 const generateDefensesJob = aiJobs.jobs['GenerateDefenses'];
 const currentRequestJob = aiJobs.jobs.FinalRequirements;
 const finalReqJob = !readOnly && currentRequestJob?.caseId === caseId ? currentRequestJob : undefined;
 const defensesSubmission = readOnly ? undefined : readAiJobSubmission(aiJobs, caseId, 'GenerateDefenses');
 const requestsSubmission = readOnly ? undefined : readAiJobSubmission(aiJobs, caseId, 'FinalRequirements');
 const [isLoading, setIsLoading] = useState(false);
 const [isSubmittingParallel, setIsSubmittingParallel] = useState(false);
 const [isCancellingAnalysis, setIsCancellingAnalysis] = useState(false);
 const [analysisDefenseId, setAnalysisDefenseId] = useState<string>();
 const [repeatAction, setRepeatAction] = useState<{ intent: AiRepeatIntent; defenseId?: string } | null>(null);
 const [search, setSearch] = useState('');
 const [newDefenseTitle, setNewDefenseTitle] = useState('');
 const [newDefenseType, setNewDefenseType] = useState<DefenseType>('Substantive');
 const [addDefenseError, setAddDefenseError] = useState('');
 const [isAddingDefense, setIsAddingDefense] = useState(false);
 const { isOpen, onOpen, onClose } = useDisclosure();
 const closeAddDefense = () => {
   setAddDefenseError('');
   onClose();
 };
 const [isDeletingDefense, setIsDeletingDefense] = useState(false);
 const [defenseToDelete, setDefenseToDelete] = useState<MemoDefense | null>(null);
 const [deleteError, setDeleteError] = useState('');
 const { reading, listHeadingRef, selectedItemRef, detailsHeadingRef, backButtonRef, showDetails, returnToList } = useOfficeSectionNavigation();
 const defenseChoicesRef = useRef<HTMLDivElement>(null);
 const listEnd = useRef<HTMLButtonElement>(null);
 const fetchingIdsRef = useRef<Set<string>>(new Set());
 const analysisToastRef = useRef<string | undefined>(undefined);
 const lastAnnouncedAnalysisStateRef = useRef<string | null>(null);
 const handledCompletedAnalysisJobRef = useRef<string | null>(null);

 const defenseAnalysisJobs = useAppSelector((state) => state.aiJobs.defenseAnalysisJobs);
 const savedParallelTracking = useAppSelector(
   (state) => (state.smartAnalysis as unknown as { parallelDefenseTracking: ParallelDefenseTracking | null }).parallelDefenseTracking,
 );
 const parallelTracking = savedParallelTracking?.caseId === caseId && savedParallelTracking.runId === runId
   ? savedParallelTracking : null;

 const isGeneratingFinalReq = Boolean(requestsSubmission && !requestsSubmission.errorMessage) ||
   finalReqJob?.status === 'Queued' || finalReqJob?.status === 'Processing';

 const allDefenses = useMemo(() => listMemoDefenses(defenses), [defenses]);

 const activeDefense = allDefenses.find(item => item.id === view.activeDefenseId) ?? allDefenses[0];
 const activeDefenseId = activeDefense?.id;
 const openDefense = (defenseId: string) => {
   setView(current => ({ ...current, activeDefenseId: defenseId }));
   showDetails();
 };

 const updateTitleDraft = (defenseId: string, title?: string) => {
   setView(current => {
     const titleDrafts = { ...current.titleDrafts };
     if (title === undefined) delete titleDrafts[defenseId];
     else titleDrafts[defenseId] = title;
     return { ...current, titleDrafts };
   });
 };

 useEffect(() => {
 if (!activeDefenseId || activeDefenseId.startsWith('local-') || explanationsCache[activeDefenseId] || fetchingIdsRef.current.has(activeDefenseId)) return;
 const id = activeDefenseId;
 fetchingIdsRef.current.add(id);
 dispatch(thunkGetDefenseAnalysis({ defenseId: id })).unwrap()
 .then((response: { memorandum?: TDefenseMemorandum }) => {
 dispatch(hydrateStep({
 stepNumber: 3,
 result: { defenseId: id, explanation: response.memorandum }
 }));
 })
 .catch(() => { /* swallow */ })
 .finally(() => { fetchingIdsRef.current.delete(id); });
 }, [activeDefenseId, explanationsCache, dispatch]);

 // Pre-load analyses for all non-local defenses on page load/refresh
 const batchFetchedRef = useRef(false);
 useEffect(() => {
 if (!allDefenses.length || batchFetchedRef.current) return;
 batchFetchedRef.current = true;
 const toFetch = allDefenses.filter(
  (d) => !d.isLocal && !d.id.startsWith('local-') && !explanationsCache[d.id] && !fetchingIdsRef.current.has(d.id)
 );
 for (const d of toFetch) {
  fetchingIdsRef.current.add(d.id);
  dispatch(thunkGetDefenseAnalysis({ defenseId: d.id })).unwrap()
  .then((response: { memorandum?: TDefenseMemorandum }) => {
   if (response?.memorandum) {
   dispatch(hydrateStep({
    stepNumber: 3,
    result: { defenseId: d.id, explanation: response.memorandum },
   }));
   }
  })
  .catch(() => { /* defense has no analysis yet, that's OK */ })
  .finally(() => { fetchingIdsRef.current.delete(d.id); });
 }
 }, [allDefenses, explanationsCache, dispatch]);

 useEffect(() => {
 if (currentJob?.status ==='Queued' || currentJob?.status ==='Processing') return;
 setIsLoading(false);
 }, [currentJob?.status]);

 useEffect(() => {
 if (currentJob?.status !=='Completed') return;

 const completedAnalysis = getCompletedDefenseAnalysis(currentJob.resultJson);
 if (completedAnalysis) {
 const completedJobKey = `${currentJob.id}:${currentJob.resultJson ??''}`;
 if (handledCompletedAnalysisJobRef.current === completedJobKey) return;
 handledCompletedAnalysisJobRef.current = completedJobKey;
 dispatch(hydrateStep({
   stepNumber: 3,
   result: { defenseId: completedAnalysis.defenseId, explanation: completedAnalysis.memorandum },
 }));
 return;
 }

 const id = analysisDefenseId ?? activeDefenseId;
 if (!id || id.startsWith('local-') || explanationsCache[id] || fetchingIdsRef.current.has(id)) return;
 fetchingIdsRef.current.add(id);
 dispatch(thunkGetDefenseAnalysis({ defenseId: id })).unwrap()
 .then((response: { memorandum?: TDefenseMemorandum }) => {
 if (!response.memorandum) return;
 dispatch(hydrateStep({
 stepNumber: 3,
 result: { defenseId: id, explanation: response.memorandum }
 }));
 })
 .catch(() => { /* fallback is best-effort */ })
 .finally(() => { fetchingIdsRef.current.delete(id); });
 }, [activeDefenseId, analysisDefenseId, currentJob?.id, currentJob?.resultJson, currentJob?.status, dispatch, explanationsCache]);

 useEffect(() => {
 const currentAnalysisStateKey = currentJob
 ? `${currentJob.id}:${currentJob.status}:${currentJob.errorMessage ??''}`
 : null;
 if (currentJob?.status ==='Queued' || currentJob?.status ==='Processing') {
 if (!analysisToastRef.current && lastAnnouncedAnalysisStateRef.current !== currentAnalysisStateKey) {
 analysisToastRef.current = sileo.show({
 type:'loading',
 title: currentJob.status ==='Queued' ?'مساعدك الذكي شغال الآن...' :'جاري تحليل الدفع...',
 });
 lastAnnouncedAnalysisStateRef.current = currentAnalysisStateKey;
 }
 } else if (currentJob) {
 if (analysisToastRef.current) {
 sileo.dismiss(analysisToastRef.current);
 analysisToastRef.current = undefined;
 }
 if (lastAnnouncedAnalysisStateRef.current !== currentAnalysisStateKey) {
 if (currentJob.status ==='Completed') {
 sileo.success({ title:'تم تحليل الدفع بنجاح' });
 }
 if (currentJob.status ==='Failed') {
 sileo.error({ title: `فشل تحليل الدفع: ${currentJob.errorMessage ??'خطأ غير معروف'}` });
 }
 lastAnnouncedAnalysisStateRef.current = currentAnalysisStateKey;
 }
 }
 return () => {
 if (analysisToastRef.current) {
 sileo.dismiss(analysisToastRef.current);
 analysisToastRef.current = undefined;
 }
 };
 }, [currentJob]);

 const reGenerateDefenses = async (repeatIntent?: AiRepeatIntent) => {
 if (!factAnalysis) {
 sileo.error({ title:'التحليل القانوني غير متوفر' });
 return;
 }
 if (!finalFacts.trim()) {
   sileo.error({ title: 'ارجع لمراجعة الوقائع واختر واقعة واحدة على الأقل قبل توليد الدفوع.' });
   return;
 }
 const loadingToast = sileo.show({ type:"loading", title:'جاري توليد قائمة الدفوع...' });
 setAnalysisDefenseId(undefined);
 setIsLoading(true);
 try {
 const submitted = await dispatch(thunkSubmitAiJob({
 caseId,
 stepType:'GenerateDefenses',
 inputJson: JSON.stringify({ caseId, caseFacts: finalFacts, legalAnalysis: factAnalysis }),
 ...(repeatIntent && { repeatIntent, confirmationAcceptedAt: new Date().toISOString() }),
 }));
 if (thunkSubmitAiJob.fulfilled.match(submitted)) {
   sileo.success({ title:'مساعدك الذكي بدأ في توليد قائمة دفوع جديدة...' });
 }
 } finally {
 sileo.dismiss(loadingToast);
 setIsLoading(false);
 }
 };

 const generateDetailedExplanation = async (defense: TDefense, repeatIntent?: AiRepeatIntent) => {
 if (currentJob && (currentJob.status ==='Queued' || currentJob.status ==='Processing')) {
 sileo.error({ title:'يوجد تحليل قيد التشغيل بالفعل. انتظر حتى ينتهي أولاً.' });
 return;
 }
 setView(current => ({ ...current, activeDefenseId: defense.id }));
 setAnalysisDefenseId(defense.id);
 setIsLoading(true);
 try {
 await dispatch(thunkSubmitAiJob({
 caseId,
 stepType:'AnalysisDefense',
 ...(repeatIntent && { repeatIntent, confirmationAcceptedAt: new Date().toISOString() }),
 inputJson: JSON.stringify({
 caseFacts: finalFacts,
 defenseId: defense.isLocal ? '00000000-0000-0000-0000-000000000000' : defense.id,
 clientDefenseId: defense.id,
 caseId,
 defenseTitle: defense.defenseTitle,
 basisFromCase: defense.basisFromCase,
 scope: defense.scope,
 })
 })).unwrap();
 } catch (error) {
 sileo.error({ title: `حدث خطأ: ${typeof error ==='string' ? error :'مشكلة بالاتصال'}` });
 } finally {
 setIsLoading(false);
 }
 };

 const handleApplyTitle = async (defenseId: string, editedDefenseTitle: string) => {
   if (readOnly || isDefenseLocked || !editedDefenseTitle) return;
   setView(current => ({ ...current, savingTitleId: defenseId }));
   try {
     await dispatch(thunkUpdateDefenseTitle({ defenseId, defenseTitle: editedDefenseTitle })).unwrap();
     dispatch(updateDefenseTitle({ defenseId, title: editedDefenseTitle }));
     setSearch('');
     updateTitleDraft(defenseId);
     sileo.success({ title:'تم حفظ عنوان الدفع' });
     void onDefensesMutated?.();
   } catch (error) {
     sileo.error({ title: typeof error === 'string' ? error : 'تعذر حفظ عنوان الدفع' });
   } finally {
     setView(current => ({ ...current, savingTitleId: undefined }));
   }
 };

 const handleAddDefense = async () => {
    const title = newDefenseTitle.trim();
    if (!title || isDefenseLocked) return;
    setAddDefenseError('');
    setIsAddingDefense(true);
    try {
      const createdDefense = await dispatch(
        thunkCreateDefense({
          caseId,
          defenseTitle: title,
          type: newDefenseType,
        })
      ).unwrap() as TDefense;
      dispatch(
        addDefense({
          id: createdDefense.id,
          defenseTitle: createdDefense.defenseTitle,
          basisFromCase: createdDefense.basisFromCase,
          scope: createdDefense.scope,
          strength: createdDefense.strength,
          type: newDefenseType,
        })
      );
      setNewDefenseTitle('');
      setSearch('');
      setNewDefenseType('Substantive');
      closeAddDefense();
      setView(current => ({ ...current, activeDefenseId: createdDefense.id, filter: 'all' }));
      showDetails();
      void onDefensesMutated?.();
      await generateDetailedExplanation(createdDefense);
    } catch (error) {
      setAddDefenseError(typeof error === 'string' && error.trim() ? error : 'تعذّر إضافة الدفع. جرّب مرة تانية.');
    } finally {
      setIsAddingDefense(false);
    }
  };

 const cancelCurrentDefenseAnalysis = async () => {
 setIsCancellingAnalysis(true);
 try {
 await dispatch(thunkCancelAiJob({ caseId, stepType:'AnalysisDefense' })).unwrap();
 sileo.success({ title:'تم إلغاء تحليل الدفع الجاري' });
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذر إلغاء تحليل الدفع' });
 } finally {
 setIsCancellingAnalysis(false);
 }
 };

 const linkedDefense = new URLSearchParams(location.search).get('defense');
 const openedDefense = useRef('');
 const linkedMatch = linkedDefense && allDefenses.some(d => d.id === linkedDefense);
 useEffect(() => {
   if (!linkedDefense || !linkedMatch || openedDefense.current === linkedDefense) return;
   openedDefense.current = linkedDefense;
   setView(previous => ({ ...previous, activeDefenseId:linkedDefense, filter:'all' }));
   showDetails();
 },[linkedDefense,linkedMatch,setView,showDetails]);

 const needsRequests = !readOnly && !finalRequirements?.length && !requestsSubmission && !isGeneratingFinalReq &&
   finalReqJob?.status !== 'Completed' && finalReqJob?.status !== 'Failed';
 const handleNext = () => {
   goToRequests();
   if (!needsRequests) return;
   void dispatch(thunkSubmitAiJob({
     caseId,
     stepType: 'FinalRequirements',
     inputJson: JSON.stringify({ caseId, caseFacts: finalFacts, selectedDefenses: selectedDefensesForRequests }),
   }));
 };

 const getDefenseExport = (defense: MemoDefense) => {
   const analysis = explanationsCache[defense.id];
   if (!analysis) return null;
   const title = `تحليل الدفع: ${defense.defenseTitle}`;
   const legalTexts = analysis.legalTextsFull?.map(text => ({
     label: [text.lawName, text.articleNumber && `المادة ${text.articleNumber}`].filter(Boolean).join(' - '),
     text: text.fullText,
   }));
   const precedents = analysis.cassationPrecedentsFull?.map(precedent => ({
     label: [precedent.appealNumber && `طعن ${precedent.appealNumber}`, precedent.judicialYear && `لسنة ${precedent.judicialYear}`,
       precedent.sessionDate && `(${precedent.sessionDate})`].filter(Boolean).join(' '),
     text: precedent.fullText,
   }));
   const sections: { heading: string; paragraphs: { label?: string; text: string }[] }[] = [
     { heading: 'التأصيل القانوني', paragraphs: [{ text: analysis.introduction }] },
     { heading: 'الأساس الواقعي', paragraphs: [{ text: analysis.factualBasis }] },
     { heading: 'النصوص القانونية', paragraphs: legalTexts ?? [] },
     { heading: 'ربط النصوص بالوقائع', paragraphs: [{ text: analysis.linkingTextsToFacts || analysis.legalTextsUnavailableReason }] },
     { heading: 'السوابق القضائية', paragraphs: precedents ?? [] },
     { heading: 'التطبيق القانوني', paragraphs: [{ text: analysis.legalApplication }] },
     { heading: 'الحجج المضادة والرد', paragraphs: [{ text: analysis.counterArgumentsAndResponse }] },
     { heading: 'الأثر القانوني للقبول', paragraphs: [{ text: analysis.legalEffectOfAcceptance }] },
     { heading: 'نقاط القوة والمخاطر', paragraphs: [{ text: analysis.strengthsAndRisks }] },
   ];
   const populatedSections = sections
     .map(({ heading, paragraphs }) => ({ heading, paragraphs: paragraphs.filter(paragraph => paragraph.label || paragraph.text?.trim()) }))
     .filter(({ paragraphs }) => paragraphs.length > 0);
   const escapeText = (content: string) => content.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
   const html = `<div dir="rtl" style="font-family: Arial, sans-serif; text-align: right; line-height: 1.8;">
     <h2 style="color: #9b6a00; margin-bottom: 20px;">${escapeText(title)}</h2>
     ${populatedSections.map(({ heading, paragraphs }) => `
       <h3 style="color: #3b3b3b; margin-top: 15px;">${heading}</h3>
       ${paragraphs.map(({ label, text }) => `<p>${label ? `<strong>${escapeText(label)}</strong><br/>` : ''}${escapeText(text ?? '').replace(/\r?\n/g, '<br/>')}</p>`).join('')}
     `).join('')}
   </div>`;
   const plainText = [title, ...populatedSections.map(({ heading, paragraphs }) =>
     `${heading}:\n${paragraphs.map(({ label, text }) => [label, text].filter(Boolean).join('\n')).join('\n')}`)].join('\n\n');
   return { html, plainText };
 };

 const copyAnalysis = async (defense: MemoDefense) => {
   const analysisExport = getDefenseExport(defense);
   if (!analysisExport) return;
   const clipboard = navigator.clipboard;
   if (typeof ClipboardItem === 'function' && clipboard?.write) {
     try {
       await clipboard.write([new ClipboardItem({
         'text/html': new Blob([analysisExport.html], { type: 'text/html' }),
         'text/plain': new Blob([analysisExport.plainText], { type: 'text/plain' }),
       })]);
       sileo.success({ title: 'تم النسخ بشكل يسهل لصقه في وورد' });
       return;
     } catch {
       // Some browsers accept plain text even when rich clipboard writes fail.
     }
   }
   try {
     await clipboard.writeText(analysisExport.plainText);
     sileo.success({ title: 'تم النسخ كنص' });
   } catch {
     sileo.error({ title: 'تعذّر النسخ. يمكنك تنزيل ملف Word.' });
   }
 };

 const downloadDoc = (defense: MemoDefense) => {
 const analysisExport = getDefenseExport(defense);
 if (!analysisExport) return;
 const header = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>تحليل الدفع</title></head><body>`;
 const footer ="</body></html>";
 const html = header + analysisExport.html + footer;
 const blob = new Blob(['\ufeff', html], { type:'application/msword' });
 const url = URL.createObjectURL(blob);
 const link = document.createElement('a');
 link.href = url;
 link.download = `تحليل_دفع_${defense.defenseTitle.replace(/\s+/g,'_')}.doc`;
 document.body.appendChild(link);
 link.click();
 document.body.removeChild(link);
 URL.revokeObjectURL(url);
 sileo.success({ title:'تم حفظ الملف' });
 };

 const isWaitingForDefenses = !defenses && generateDefensesJob && (generateDefensesJob.status ==='Queued' || generateDefensesJob.status ==='Processing');
 const isWaitingForSummaryAfterDefenses = generateDefensesJob?.status ==='Completed' && !defenses;
 const isShellLoading = isWaitingForDefenses || isWaitingForSummaryAfterDefenses || (loading ==='pending' && !defenses && !isGeneratingFinalReq);
 const isAnalyzingDefense = isLoading || currentJob?.status ==='Queued' || currentJob?.status ==='Processing';
 const isMutatingDefense = Boolean(view.savingTitleId) || isAddingDefense || isDeletingDefense;
 const isParallelAnalysisRunning = isSubmittingParallel || Boolean(parallelTracking?.isRunning);
 const isDefenseLocked = isCheckingDefenseBatch || isAnalyzingDefense || isParallelAnalysisRunning || isMutatingDefense || isGeneratingFinalReq;
 const hasUnsavedDefenseChanges = !readOnly && (isAddingDefense || isDeletingDefense ||
   (isOpen && newDefenseTitle.trim() !== ''));

 useUnsavedWork(hasUnsavedDefenseChanges, 'بيانات الدفع لم تُحفظ بعد. إذا غادرت الصفحة الآن ستفقدها.');

 const isDefenseBeingAnalyzed = (defenseId: string) => {
   const jobId = parallelTracking?.defenseJobMap[defenseId];
   return (isAnalyzingDefense && defenseId === analysisDefenseId) || Boolean(jobId && isActiveAiJob(defenseAnalysisJobs[jobId]));
 };
 const analyzedCount = allDefenses.filter(d => explanationsCache[d.id]).length;
 const includedCount = selectedDefensesForRequests.length;
 const inclusionSummary = `${includedCount.toLocaleString('ar-EG')} من ${allDefenses.length.toLocaleString('ar-EG')} في المذكرة`;
 const canFilterDefenses = analyzedCount > 0 && analyzedCount < allDefenses.length;
 const showAnalyzeRemaining = !readOnly && !isGeneratingFinalReq && !parallelTracking?.isRunning &&
   analyzedCount < allDefenses.length;
 const canSearch = allDefenses.length >= reviewSearchThreshold;
 const term = canSearch ? normalizeCaseSearchText(search) : '';
 const searchResults = term ? allDefenses.filter(item =>
   normalizeCaseSearchText(item.defenseTitle).includes(term)) : allDefenses;
 const readyResults = searchResults.filter(item => explanationsCache[item.id]).length;
 const shownFilter = canFilterDefenses ? view.filter : 'all';
 const defensesForFilter = (filter: string) => searchResults.filter(defense =>
   filter === 'all' || (filter === 'ready') === Boolean(explanationsCache[defense.id]));
 const visibleDefenses = defensesForFilter(shownFilter);
 const clearFilters = () => {
   setSearch('');
   setView(current => ({ ...current, filter: 'all' }));
 };

 useEffect(() => {
   const list = defenseChoicesRef.current;
   const selected = selectedItemRef.current?.parentElement;
   if (list && !selected) list.scrollTop = 0;
   if (!list || !selected || !list.clientHeight || list.scrollHeight <= list.clientHeight) return;

   const listTop = list.getBoundingClientRect().top + list.clientTop;
   const row = selected.getBoundingClientRect();
   if (row.top < listTop) list.scrollTop += row.top - listTop;
   else if (row.bottom > listTop + list.clientHeight) list.scrollTop += row.bottom - listTop - list.clientHeight;
 }, [activeDefenseId, selectedItemRef, shownFilter, term, visibleDefenses.length]);

 useEffect(() => {
   if (shownFilter !== view.filter) setView(current => ({ ...current, filter: shownFilter }));
 }, [shownFilter, view.filter, setView]);

 const confirmDeleteDefense = async () => {
   if (!defenseToDelete || isDeletingDefense || readOnly) return;
   const defenseId = defenseToDelete.id;
   setIsDeletingDefense(true);
   setDeleteError('');
   try {
     await dispatch(thunkDeleteDefense({ defenseId })).unwrap();
     const nextDefense = visibleDefenses.find(defense => defense.id !== defenseId);
     dispatch(deleteDefense({ caseId, defenseId }));
     updateTitleDraft(defenseId);
     setView(current => current.activeDefenseId === defenseId
       ? { ...current, activeDefenseId: nextDefense?.id ?? '' }
       : current);
     setDefenseToDelete(null);
     void onDefensesMutated?.();
     sileo.success({ title: 'تم حذف الدفع' });
   } catch {
     setDeleteError('تعذّر حذف الدفع. جرّب مرة تانية.');
   } finally {
     setIsDeletingDefense(false);
   }
 };

 const changeDefenseFilter = (filter: string) => {
   const matchingDefenses = defensesForFilter(filter);
   const selected = matchingDefenses.find(defense => defense.id === activeDefenseId) ?? matchingDefenses[0];
   setView(current => ({ ...current, activeDefenseId: selected?.id ?? current.activeDefenseId, filter }));
 };

 const handleAnalyzeAll = async () => {
   const unanalyzed = allDefenses.filter((d) => !explanationsCache[d.id]);
   if (unanalyzed.length === 0) {
     sileo.success({ title: 'جميع الدفوع محللة بالفعل' });
     return;
   }
   setIsSubmittingParallel(true);
   const loadingToast = sileo.show({ type: 'loading', title: `جاري تحضير وبدء تحليل ${unanalyzed.length} دفع بالتوازي...` });
   dispatch(clearDefenseAnalysisJobs());
   const defenses = unanalyzed.map((d) => ({
     defenseId: d.id,
     clientDefenseId: d.id,
     defenseTitle: d.defenseTitle,
     basisFromCase: d.basisFromCase,
     scope: d.scope,
   }));
   try {
     const result = await dispatch(thunkSubmitParallelDefenseAnalyses({ caseId, caseFacts: finalFacts, defenses })).unwrap();
     if (result.failed.length > 0) {
       sileo.error({ title: `تعذّر بدء تحليل ${result.failed.length.toLocaleString('ar-EG')} من الدفوع.` });
     }
     if (!result.submitted.length) return;
     const defenseJobMap: Record<string, string> = {};
     for (const s of result.submitted) {
       defenseJobMap[s.defenseId] = s.jobId;
     }
     dispatch(startParallelDefenseTracking({
       caseId,
       runId,
       defenseJobMap,
     }));
     sileo.success({ title: `بدأ تحليل ${result.submitted.length} دفع بالتوازي` });
   } catch (error) {
     sileo.error({ title: typeof error === 'string' ? error : 'فشل بدء التحليل المتوازي' });
   } finally {
     sileo.dismiss(loadingToast);
     setIsSubmittingParallel(false);
   }
 };

 const defenseNamesMap = useMemo(() => {
   const map: Record<string, string> = {};
   for (const d of allDefenses) {
     map[d.id] = d.defenseTitle;
   }
   return map;
 }, [allDefenses]);

 const confirmDefenseRepeat = () => {
   if (!repeatAction) return;
   const { intent, defenseId } = repeatAction;
   setRepeatAction(null);
   if (!defenseId) {
     void reGenerateDefenses(intent);
     return;
   }
   const defense = allDefenses.find(item => item.id === defenseId);
   if (defense) void generateDetailedExplanation(defense, intent);
 };

 const showRegenerateConfirmation = () => setRepeatAction({
   intent: generateDefensesJob?.status === 'Failed' ? 'RetryAfterFailure' : 'RegenerateAfterSuccess',
 });

 return (
 <UnifiedStepShell
 isLoading={isShellLoading || Boolean(!defenses && defensesSubmission && !defensesSubmission.errorMessage)}
 hasFailed={Boolean(!defenses && defensesSubmission?.errorMessage)}
 errorMessage={defensesSubmission?.errorMessage}
 onRetry={readOnly ? undefined : generateDefensesJob ? showRegenerateConfirmation : () => { void reGenerateDefenses(); }}
 loadingTitle="جاري إنشاء الدفوع من الوقائع..."
 loadingSubtitle="يعمل المحرك الذكي على معالجة النص وبناء دفوع متينة وفق الأنظمة والسوابق القضائية."
 steps={[]}
 >
 {!isLoading && finalReqJob?.status ==='Failed' && (
 <AnalysisStageBanner label="فشل العملية" tone="danger">
 {finalReqJob.errorMessage ||'تعذّر إنشاء المتطلبات النهائية. أعد المحاولة.'}
 </AnalysisStageBanner>
 )}

 {allDefenses.length > 0 && activeDefense && (
 <div className="office-memo-defense">
   <section className="office-panel office-memo-stage office-memo-defense-list">
     <div className="office-panel-head office-memo-defense-list-head">
       <div>
         <h2 ref={listHeadingRef} tabIndex={-1}>الدفوع</h2>
         <p className="office-memo-muted" role="status">
           {inclusionSummary}
         </p>
       </div>
       {!readOnly && (
         <div className="office-memo-defense-header-tools">
           <OfficeButton secondary icon={Plus} onClick={onOpen} disabled={isDefenseLocked}>إضافة دفع</OfficeButton>
           <button type="button" className="office-link" disabled={isDefenseLocked} onClick={showRegenerateConfirmation}>
             إعادة توليد الدفوع
           </button>
         </div>
       )}
     </div>
     {(canFilterDefenses || canSearch) && (
       <div className="office-memo-defense-controls">
         {canSearch && <OfficeSearch label="ابحث بعنوان الدفع" value={search} onChange={setSearch} />}
         {canFilterDefenses && (
           <div className="review-filters office-defense-filters" role="group" aria-label="عرض الدفوع">
             {([
               ['all', 'الكل', searchResults.length],
               ['ready', 'جاهزة', readyResults],
               ['pending', 'تحتاج تحليل', searchResults.length - readyResults],
             ] as const).map(([value, label, count]) => (
               <button key={value} type="button" aria-pressed={shownFilter === value}
                 onClick={() => changeDefenseFilter(value)}>
                 {label} <span>{count.toLocaleString('ar-EG')}</span>
               </button>
             ))}
           </div>
         )}
       </div>
     )}

     {parallelTracking?.isRunning && (
       <ParallelDefenseProgress tracking={parallelTracking} defenseNames={defenseNamesMap}
         defenseAnalysisJobs={defenseAnalysisJobs} />
     )}

     <ReviewColumns title="الدفوع" count={visibleDefenses.length} end={listEnd} inclusion="في المذكرة" />
     <div className="office-memo-choices" ref={defenseChoicesRef}>
       {visibleDefenses.map(item => {
         const ready = Boolean(explanationsCache[item.id]);
         const analyzing = isDefenseBeingAnalyzed(item.id);
         const included = ready && !excludedIds.includes(item.id);
         return (
           <div key={item.id} className="office-memo-defense-row" data-reading-link={item.id} data-current={reading && visibleDefenses.some(d => d.id === reading) ? reading === item.id : activeDefense.id === item.id}>
             <button type="button" className="office-memo-defense-choice" aria-pressed={activeDefense.id === item.id}
               ref={activeDefense.id === item.id ? selectedItemRef : undefined}
               onClick={() => openDefense(item.id)}>
               <strong>{item.defenseTitle}</strong>
               <span>{item.categoryLabel} · {analyzing ? 'جارٍ التحليل…' : ready ? 'جاهز' : 'يحتاج تحليل'}</span>
               <ChevronLeft size={18} aria-hidden="true" />
             </button>
             {ready && (
               <MemoInclusionControl label={`إدراج ${item.defenseTitle} في المذكرة`} included={included}
                 readOnly={readOnly || isGeneratingFinalReq} onToggle={() => onToggleDefense(item.id)} />
             )}
           </div>
         );
       })}
       {visibleDefenses.length === 0 && <div className="review-empty">
         <p role="status">لا توجد دفوع مطابقة.</p>
         <button type="button" className="office-link" onClick={clearFilters}>عرض كل الدفوع</button>
       </div>}
     </div>
     {visibleDefenses.length >= reviewSearchThreshold && (
       <button ref={listEnd} type="button" className="review-jump" onClick={() => listHeadingRef.current?.focus()}>
         العودة للدفوع <ArrowUp size={15} aria-hidden />
       </button>
     )}
     {!readOnly && (
       <div className="office-memo-stage-footer office-memo-choice-actions">
         {defensesSubmission?.errorMessage && (
           <p className="office-memo-error" role="alert">{defensesSubmission.errorMessage}</p>
         )}
         {isGeneratingFinalReq && (
           <p className="office-memo-muted" role="status">تقدر تعدّل اختيارات الدفوع بعد تجهيز الطلبات.</p>
         )}
         {includedCount === 0 && <p className="office-memo-muted">
           {analyzedCount > 0 ? 'أضف دفعًا واحدًا على الأقل للمذكرة.' : 'حلّل دفعًا واحدًا على الأقل للمتابعة.'}
         </p>}
         {includedCount > 0 && allDefenses.length > 3 && (
           <span className="office-memo-muted office-memo-footer-count" aria-hidden>{inclusionSummary}</span>
         )}
         {showAnalyzeRemaining && (
           <button className="office-link" type="button" onClick={() => { void handleAnalyzeAll(); }}
             disabled={isDefenseLocked || isSubmittingParallel}>
             {isSubmittingParallel ? 'جارٍ بدء التحليل…' : `حلّل كل الدفوع المتبقية (${(allDefenses.length - analyzedCount).toLocaleString('ar-EG')})`}
           </button>
         )}
         <AnalysisStageActionButton label={isCheckingDefenseBatch ? 'جارٍ التحقق من التحليلات…' : needsRequests ? 'إنشاء الطلبات والمتابعة' : 'انتقل للطلبات'} icon={IoArrowBackOutline}
           onClick={handleNext} disabled={includedCount === 0 || isCheckingDefenseBatch || isAnalyzingDefense || isParallelAnalysisRunning} />
       </div>
     )}
   </section>

   {visibleDefenses.length > 0 && <div className="office-defense-reading">
     <OfficeBackToList ref={backButtonRef} onClick={returnToList}>العودة للدفوع</OfficeBackToList>
     {visibleDefenses.map((defense, index) => {
       const current = activeDefenseId === defense.id;
       const analysis = explanationsCache[defense.id];
       const analyzing = isDefenseBeingAnalyzed(defense.id);
       const strength = defenseStrengthLabels.get(defense.strength);
       const titleDraft = view.titleDrafts[defense.id];
       const title = titleDraft?.trim();
       const canSaveTitle = !isDefenseLocked && !!title && title !== defense.defenseTitle.trim();
       return <article className="office-panel" key={defense.id} data-reading-id={defense.id} data-current={reading ? reading === defense.id : current}>
         <header className="office-defense-reading-head">
           <span>{(index + 1).toLocaleString('ar-EG')} · {defense.categoryLabel}
             {strength && ' · التقدير الآلي ' + strength}
           </span>
           <span>{analyzing ? 'جارٍ التحليل…' : analysis ? 'جاهز' : 'يحتاج تحليل'}</span>
         </header>
         <h3 ref={current ? detailsHeadingRef : undefined} tabIndex={-1}>{defense.defenseTitle}</h3>
         {defense.scope && <p className="office-defense-scope"><strong>نطاق الدفع</strong> · {defense.scope}</p>}
         {defense.basisFromCase && defense.basisFromCase !== analysis?.factualBasis && defense.basisFromCase !== analysis?.introduction && (
           <p className="office-defense-scope"><strong>السند من القضية</strong> · {defense.basisFromCase}</p>
         )}
         {analysis && <DefenseAnalysisText analysis={analysis} />}
         {!readOnly && titleDraft !== undefined && (
           <form className="office-memo-rename office-reference-fields" onSubmit={event => {
             event.preventDefault();
             if (canSaveTitle) void handleApplyTitle(defense.id, title);
           }}>
             <label className="office-field">
               عنوان الدفع
               <input value={titleDraft} onChange={event => updateTitleDraft(defense.id, event.currentTarget.value)}
                 autoFocus required disabled={isDefenseLocked} />
             </label>
             <div className="flex flex-wrap gap-2">
               <OfficeButton type="submit" secondary disabled={!canSaveTitle}>
                 {view.savingTitleId === defense.id ? 'جارٍ الحفظ…' : 'حفظ العنوان'}
               </OfficeButton>
               <OfficeButton secondary disabled={isDefenseLocked} onClick={() => updateTitleDraft(defense.id)}>إلغاء التعديل</OfficeButton>
             </div>
           </form>
         )}
         {analyzing && !isParallelAnalysisRunning && (
         <div className="flex flex-col gap-4">
         <AnalysisStepShell
         isLoading
         hasFailed={false}
         loadingTitle="جاري تحليل الدفع..."
         loadingSubtitle="يعمل المحرك الذكي على بناء التأصيل القانوني والسوابق القضائية لهذا الدفع."
         >
         <div />
         </AnalysisStepShell>
         {!readOnly && defense.id === analysisDefenseId && <div className="flex justify-center">
         <button
         type="button"
         onClick={cancelCurrentDefenseAnalysis}
         disabled={isCancellingAnalysis}
         className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[var(--danger-soft)] dark:border-red-800/50 bg-white dark:app-surface-muted text-[var(--danger-text)] text-sm font-bold hover:bg-[var(--danger-soft)] dark:hover:bg-red-950/30 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
         >
         <IoTrashOutline className="text-base" />
         {isCancellingAnalysis ?'جاري الإلغاء...' :'إلغاء التحليل'}
         </button>
         </div>}
         </div>
         )}
         {!analysis && !analyzing && (
           <div className="office-memo-stage-footer">
             <p className="office-memo-muted">لا يوجد تحليل محفوظ لهذا الدفع.</p>
             {!readOnly && (
               <AnalysisStageActionButton label="حلّل الدفع" icon={IoSparklesOutline} variant="secondary"
                 disabled={isDefenseLocked} onClick={() => { void generateDetailedExplanation(defense); }} />
             )}
           </div>
         )}
         {!readOnly && <div className="office-defense-actions">
           {titleDraft === undefined && <button type="button" className="office-link" disabled={isDefenseLocked}
             onClick={() => updateTitleDraft(defense.id, defense.defenseTitle)}>تعديل العنوان</button>}
           {analysis && <>
             <button type="button" className="office-link" onClick={() => void copyAnalysis(defense)}>نسخ النص</button>
             <button type="button" className="office-link" onClick={() => downloadDoc(defense)}>تنزيل Word</button>
             <button type="button" className="office-link" disabled={isDefenseLocked} onClick={() => setRepeatAction({
               intent: 'RegenerateAfterSuccess', defenseId: defense.id,
             })}>إعادة التحليل</button>
           </>}
           <button type="button" className="office-link office-defense-delete" disabled={isDefenseLocked}
             onClick={() => { setDeleteError(''); setDefenseToDelete(defense); }}>حذف الدفع</button>
         </div>}
       </article>;
     })}
   </div>}

</div>
 )}

        <FormModal
          isOpen={isOpen}
          onClose={closeAddDefense}
          title="إضافة دفع جديد"
          appearance="office"
          isDismissable={!isAddingDefense}
        >
          <form dir="rtl" className="office-save-facts office-reference-fields" onSubmit={event => {
            event.preventDefault();
            void handleAddDefense();
          }}>
            <label className="office-field">عنوان الدفع
              <input value={newDefenseTitle} onChange={event => {
                setNewDefenseTitle(event.currentTarget.value);
                setAddDefenseError('');
              }} required disabled={isDefenseLocked} autoFocus />
            </label>
            <label className="office-field">نوع الدفع
              <select value={newDefenseType} disabled={isDefenseLocked}
                onChange={event => {
                  setNewDefenseType(event.currentTarget.value as DefenseType);
                  setAddDefenseError('');
                }}>
                {Object.entries(defenseTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {addDefenseError && <p role="alert" className="text-[var(--danger-text)]">{addDefenseError}</p>}
            <div className="office-save-actions">
              <OfficeButton type="submit" icon={Plus} disabled={isDefenseLocked || !newDefenseTitle.trim()}>
                {isAddingDefense ? 'جارٍ إضافة الدفع…' : 'إضافة وتحليل'}
              </OfficeButton>
              <OfficeButton secondary disabled={isAddingDefense} onClick={closeAddDefense}>إلغاء</OfficeButton>
            </div>
          </form>
        </FormModal>

 {!allDefenses.length && loading !=='pending' && !isWaitingForDefenses && !isWaitingForSummaryAfterDefenses && !isLoading && !readOnly && !isGeneratingFinalReq && (
 <div className="flex flex-col items-center gap-4">
  <NotFoundImage text="لا توجد دفوع متوفرة. يجب إعادة التوليد" variant="defenses" />
  <OfficeButton onClick={generateDefensesJob ? showRegenerateConfirmation : () => { void reGenerateDefenses(); }}>
    إعادة توليد الدفوع
  </OfficeButton>
  </div>
 )}

 <ConfirmDialog
 isOpen={Boolean(defenseToDelete)}
 onClose={() => { if (!isDeletingDefense) setDefenseToDelete(null); }}
 onConfirm={confirmDeleteDefense}
 title="حذف الدفع"
 description={defenseToDelete ? `هيتحذف «${defenseToDelete.defenseTitle}» من قائمة الدفوع. لو عايز تحتفظ بيه وتستبعده من المذكرة بس، غيّر حالة إدراجه من القائمة.` : undefined}
 errorMessage={deleteError}
 confirmText={isDeletingDefense ? 'جارٍ الحذف…' : 'حذف الدفع'}
 cancelText="إلغاء"
 autoFocusCancel
 danger
 isLoading={isDeletingDefense}
 />
 {repeatAction && <AiPointConfirmDialog isOpen onCancel={() => setRepeatAction(null)} onConfirm={confirmDefenseRepeat}
   repeatIntent={repeatAction.intent} balance={balance}
   pointCost={(repeatAction.defenseId ? currentJob : generateDefensesJob)?.charge?.pointCost ?? 1}
   isSubmitting={isLoading} />}
 </UnifiedStepShell>
 );
};

export default DefensesList;
