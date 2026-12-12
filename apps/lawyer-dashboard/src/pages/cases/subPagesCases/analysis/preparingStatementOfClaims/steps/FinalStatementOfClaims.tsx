import { useEffect, useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import WorkflowDraftReview from '../../../../../../components/analysisWorkflow/WorkflowDraftReview';
import { OfficeButton } from '../../../../../../components/office/OfficeUI';
import { buildClaimDocument } from '../../../../../../components/analysisWorkflow/workflowDraftDocuments';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStatementStep, statementOfClaimsThunks } from'../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import { normalizeLawsuitLegalBasis } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitLegalBasis';
import { normalizeLawsuitRequests } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitRequests';
import { normalizeLawsuitParties } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitParties';
import type { TCaseDetails, TLawsuitSubjects } from'../../../../../../redux/shared/workflowTypes';

type TFinalStatementOfClaims = {
 caseId: string;
 prevStep: () => void;
};

const previousStageLabel = 'العودة إلى الطلبات';

const asRecord = (value: unknown): Record<string, unknown> =>
 value && typeof value ==='object' ? value as Record<string, unknown> : {};

const asString = (value: unknown): string =>
 typeof value ==='string' ? value : value == null ? '' : String(value);

const escapeHtml = (value: string): string =>
 value
 .replace(/&/g, '&amp;')
 .replace(/</g, '&lt;')
 .replace(/>/g, '&gt;')
 .replace(/"/g, '&quot;')
 .replace(/'/g, '&#039;');

const splitParagraphs = (value: string): string[] =>
 value
 .split(/\n+/)
 .map((paragraph) => paragraph.trim())
 .filter(Boolean);

const isLegacyFinalDraft = (value: string): boolean =>
 Boolean(value) &&
 !value.includes('وأعلنته بالآتي') &&
 !value.includes('السند القانوني') &&
 (
 value.includes('بسم الله الرحمن الرحيم') ||
 value.includes('أولاً: نوع الدعوى والاختصاص') ||
 value.includes('ثانياً: أطراف الدعوى') ||
 value.includes('ثالثاً: موضوع الدعوى') ||
 value.includes('رابعاً: الوقائع') ||
 value.includes('ثالثاً: موضوع الدعوى ووقائعها') ||
 value.includes('ملاحظات التطبيق')
 );

const normalizeCourtName = (courtType: string): string =>
 courtType || 'المحكمة المختصة';

const FinalStatementOfClaims = ({ caseId, prevStep }: TFinalStatementOfClaims) => {
 const dispatch = useAppDispatch();
 const workflow = useAppSelector(state => state.preparingStatementOfClaimsSlice);
 const { outputs } = workflow;
 const lawsuitCaseType = useMemo(() => {
 const raw = asRecord(outputs[1]);
 if (Object.keys(raw).length === 0) return undefined;
 return {
 caseId: asString(raw.caseId ?? raw.CaseId),
 caseMainType: asString(raw.caseMainType ?? raw.case_main_type ?? raw.CaseMainType),
 caseSubType: asString(raw.caseSubType ?? raw.case_sub_type ?? raw.CaseSubType),
 courtType: asString(raw.courtType ?? raw.court_type ?? raw.CourtType),
 proceduralNature: asString(raw.proceduralNature ?? raw.procedural_nature ?? raw.ProceduralNature),
 isUrgentOrSummary: asString(raw.isUrgentOrSummary ?? raw.is_urgent_or_summary ?? raw.IsUrgentOrSummary),
 justificationSummary: asString(raw.justificationSummary ?? raw.justification_summary ?? raw.JustificationSummary),
 } as TCaseDetails;
 }, [outputs]);

 const lawsuitParties = useMemo(() => {
   const parties = normalizeLawsuitParties(outputs[2], caseId);
   return parties?.parties.length ? parties : undefined;
 }, [caseId, outputs]);

 const lawsuitSubjects = useMemo(() => {
 const raw = asRecord(outputs[3]);
 if (Object.keys(raw).length === 0) return undefined;
 return {
 caseId: asString(raw.caseId ?? raw.CaseId),
 subjectTitle: asString(raw.subjectTitle ?? raw.subject_title ?? raw.SubjectTitle),
 subjectFullText: asString(raw.subjectFullText ?? raw.subject_full_text ?? raw.SubjectFullText),
 } as TLawsuitSubjects;
 }, [outputs]);

 const lawsuitFact = useMemo(() => {
 const raw = asRecord(outputs[4]);
 const factsNarrative = asString(raw.factsNarrative ?? raw.facts_narrative ?? raw.FactsNarrative);
 const fallbackNarrative = lawsuitSubjects?.subjectFullText ?? '';
 const narrative = factsNarrative || fallbackNarrative;
 return narrative ? { factsNarrative: narrative } : undefined;
 }, [outputs, lawsuitSubjects]);

 const lawsuitLegalBasis = useMemo(
   () => normalizeLawsuitLegalBasis(outputs[5], caseId) ?? undefined,
   [caseId, outputs],
 );

 const normalizedLawsuitRequests = useMemo(
   () => normalizeLawsuitRequests(outputs[6], caseId) ?? undefined,
   [caseId, outputs],
 );

 const hasAllSections = Boolean(
 lawsuitCaseType &&
 lawsuitParties &&
 lawsuitSubjects &&
 lawsuitFact &&
 lawsuitLegalBasis &&
 normalizedLawsuitRequests,
 );

 const documentHtml = useMemo(() => {
 if (!hasAllSections || !lawsuitCaseType || !lawsuitParties || !lawsuitSubjects || !lawsuitFact || !lawsuitLegalBasis || !normalizedLawsuitRequests) {
 return'';
 }

  const claimant = lawsuitParties.parties.find((party) => party.role.includes('مدع')) ?? lawsuitParties.parties[0];
  const defendant = lawsuitParties.parties.find((party) => party.role.includes('مدعى عليه')) ?? lawsuitParties.parties[1];
  const allRequests = [
  ...normalizedLawsuitRequests.principalRequests.map((item) => ({ ...item, type:'أصلية' })),
  ...normalizedLawsuitRequests.subsidiaryRequests.map((item) => ({ ...item, type:'احتياطية' })),
  ...normalizedLawsuitRequests.proceduralRequests.map((item) => ({ ...item, type:'إجرائية' })),
  ];
  const claimantName = escapeHtml(claimant?.name || '........................................................');
  const claimantAddress = escapeHtml(claimant?.address || '........................................................');
  const claimantNationalId = claimant?.nationalId ? `، ويحمل بطاقة رقم قومي / ${escapeHtml(claimant.nationalId)}` : '';
  const defendantName = escapeHtml(defendant?.name || '........................................................');
  const defendantAddress = escapeHtml(defendant?.address || '........................................................');
  const courtName = escapeHtml(normalizeCourtName(lawsuitCaseType.courtType));
  const claimSubject = escapeHtml(lawsuitCaseType.caseSubType || lawsuitCaseType.caseMainType || lawsuitSubjects.subjectTitle || 'دعوى');
  const factsParagraphs = splitParagraphs(lawsuitFact.factsNarrative);
  const legalParagraphs = lawsuitLegalBasis.legalTexts.flatMap(text => {
   const citation = [text.articleNumber && `المادة رقم ${text.articleNumber}`, text.lawName].filter(Boolean).join(' من ');
   if (!text.articleNumber || !text.lawName || !text.articleText) {
    return [citation, text.articleText, text.applicationNotes].filter(Boolean);
   }
   return [
    `${citation} والتي نصت على أنه: ${text.articleText}`,
    text.applicationNotes && `وبانزال نص المادة سالف البيان على موضوع الدعوى يتضح بأن المدعي ${text.applicationNotes}`,
   ].filter(Boolean);
  });
  const cassationParagraphs = lawsuitLegalBasis.cassationRulings.flatMap(ruling => {
   const citation = [ruling.court, ruling.appealNumber && `الطعن رقم ${ruling.appealNumber}`,
     ruling.judicialYear && `لسنة ${ruling.judicialYear}`, ruling.sessionDate && `جلسة ${ruling.sessionDate}`];
   if (!ruling.court || !ruling.rulingText) {
    return [citation.filter(Boolean).join(' · '), ruling.rulingText, ruling.applicationNotes].filter(Boolean);
   }
   const [court, appeal, year, date] = citation;
   return [
    `وفي ذلك قضت ${court}${appeal ? ` في ${appeal}` : ''}${year ? ` ${year}` : ''}${date ? ` ${date}` : ''} بأنه: ${ruling.rulingText}`,
    ruling.applicationNotes && `وبانزال ما تقدم على موضوع الدعوى يتضح بأن المدعي ${ruling.applicationNotes}`,
   ].filter(Boolean);
  });
  const requestParagraphs = allRequests.map((request, index) =>
  `${index + 1}- (${request.type}) ${request.requestText}${request.legalReference ? ` السند: ${request.legalReference}` : ''}`
  );
  const finalRequestText = requestParagraphs.length > 0
  ? requestParagraphs.join(' ')
  : '{{الطلبات الختامية}}';

  return `
  <div style="color:inherit;font-size:18px;font-weight:700;line-height:1.9;text-align:justify;direction:rtl;">
  <p style="text-align:center;font-size:21px;margin:0 0 8px;">صحيفة ${claimSubject}</p>
  <p style="margin:0 0 8px;">إنه في يوم ........................ الموافق .... / .... / ........ الساعة ........</p>
  <p style="margin:0 0 8px;">بناءً على طلب السيد / ${claimantName}</p>
  <p style="margin:0 0 8px;">المقيم / ${claimantAddress}${claimantNationalId}</p>
  <p style="margin:0 0 8px;">ومحله المختار مكتب الأستاذ / ........................................................ المحامي.</p>
  <p style="margin:0 0 8px;">أنا ................................ محضر ${courtName} قد انتقلت في تاريخه إلى حيث إقامة:</p>
  <p style="margin:0 0 8px;">السيد / ${defendantName}</p>
  <p style="margin:0 0 8px;">ويعلن في / ${defendantAddress}</p>
  <p style="margin:0 0 12px;">مخاطباً مع / ........................................................</p>
  <p style="text-align:center;font-size:20px;margin:0 0 12px;">وأعلنته بالآتي</p>
  ${factsParagraphs.map((paragraph, index) => `<p style="margin:0 0 8px;">${index + 1}- ${escapeHtml(paragraph)}</p>`).join('')}
  <p style="text-align:center;font-size:19px;margin:12px 0 8px;">السند القانوني</p>
  ${legalParagraphs.map((paragraph) => `<p style="margin:0 0 8px;">${escapeHtml(paragraph)}</p>`).join('')}
  ${cassationParagraphs.length > 0 ? '<p style="text-align:center;font-size:19px;margin:12px 0 8px;">أحكام محكمة النقض</p>' : ''}
  ${cassationParagraphs.map((paragraph) => `<p style="margin:0 0 8px;">${escapeHtml(paragraph)}</p>`).join('')}
  <p style="text-align:center;font-size:20px;margin:12px 0 8px;">بنـــاء عليــــه</p>
  <p style="margin:0 0 8px;">أنا المحضر سالف الذكر قد انتقلت إلى حيث إقامة المعلن إليه وسلمته صورة من هذه الصحيفة للعلم بما جاء بها ونفاذ مفعولها قانوناً، وكلفته بالحضور أمام ${courtName}، وذلك بجلستها التي ستنعقد علناً في تمام الساعة التاسعة وما بعدها من صباح يوم ................ الموافق .... / .... / ........ لسماع الحكم بـ: ${escapeHtml(finalRequestText)}، مع إلزام المعلن إليه بالمصروفات ومقابل أتعاب المحاماة، وشمول الحكم بالنفاذ المعجل وبلا كفالة.</p>
  <p style="text-align:left;margin:0;">ولأجل العلم /</p>
  </div>
  `;
 }, [
 hasAllSections,
 lawsuitCaseType,
 lawsuitParties,
 lawsuitSubjects,
 lawsuitFact,
 lawsuitLegalBasis,
 normalizedLawsuitRequests,
 ]);

 const savedDraft = asString(outputs[7]);
 const draftHtml = savedDraft && !isLegacyFinalDraft(savedDraft) ? savedDraft : documentHtml;

 useEffect(() => {
  if (draftHtml && draftHtml !== savedDraft && !workflow.isReadOnly) {
   dispatch(hydrateStatementStep({ stepNumber: 7, result: draftHtml }));
  }
 }, [dispatch, draftHtml, savedDraft, workflow.isReadOnly]);

 if (!draftHtml) {
  return (
   <section className="office-panel">
    <h2>الصحيفة النهائية</h2>
    <p>أكمل كل مراحل صحيفة الدعوى حتى تظهر المسودة المجمعة.</p>
    {!workflow.isReadOnly && <OfficeButton secondary icon={ArrowRight} onClick={prevStep}>{previousStageLabel}</OfficeButton>}
   </section>
  );
 }

 return (
  <WorkflowDraftReview
   key={workflow.snapshotId ?? workflow.runId ?? caseId}
   title="الصحيفة النهائية"
   name="صحيفة دعوى"
   caseId={caseId}
   html={draftHtml}
   lastSavedAt={workflow.lastSavedAt}
   previousStage={workflow.isReadOnly ? undefined : { label: previousStageLabel, onBack: prevStep }}
   buildDocument={buildClaimDocument}
   onSave={!workflow.isReadOnly && caseId ? async html => {
    await dispatch(statementOfClaimsThunks.saveDraftStep({
     routeId: caseId,
     stepNumber: 7,
     payload: html,
    })).unwrap();
   } : undefined}
  />
 );
};

export default FinalStatementOfClaims;
