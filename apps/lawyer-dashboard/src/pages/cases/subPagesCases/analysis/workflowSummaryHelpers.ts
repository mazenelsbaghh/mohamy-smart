import { deepCamelize } from '@mohamy/shared-utils';
import type { TAppealBriefOutputs } from '../../../../redux/shared/workflowTypes';
import { firstAppealText, readAppealFindings, readAppealItems, readAppealJudgment, readAppealRequests, readAppealSources } from './appealBrief/appealResults';
import { readRulingAppealResult, readRulingDefects, rulingResultLines, rulingResultText } from './rulingAnalysis/rulingResults';

// Shared helpers for workflow stages display (used by CaseSummary and CaseAnalysis)

export const WORKFLOW_STAGES: Record<string, Array<{ outputKey: number; label: string }>> = {"defense-memo": [
  { outputKey: 1, label:'التحليل القانوني للوقائع' },
  { outputKey: 2, label:'الدفوع' },
  // outputKey 3 = per-defense analysis cache, not a displayable stage
  { outputKey: 4, label:'الطلبات الختامية' },
  { outputKey: 5, label:'المسودة النهائية' },
  ],"preparing-statement-of-claims": [
 { outputKey: 1, label:'نوع الدعوى' },
 { outputKey: 2, label:'الأطراف' },
 { outputKey: 3, label:'الموضوع' },
 { outputKey: 4, label:'الوقائع' },
 { outputKey: 5, label:'التأسيس القانوني' },
 { outputKey: 6, label:'الطلبات' },
 { outputKey: 7, label:'المسودة النهائية' },
 ],"appeal-brief": [
 { outputKey: 1, label:'بيانات الحكم' },
 { outputKey: 2, label:'تحليل التسبيب' },
 { outputKey: 3, label:'أسباب الطعن' },
 { outputKey: 4, label:'الطلبات' },
 { outputKey: 5, label:'الأسس القانونية' },
 { outputKey: 6, label:'التجميع النهائي' },
 ],"admin-complaint": [
 { outputKey: 1, label:'تصنيف الشكوى' },
 { outputKey: 2, label:'مسودة الوقائع' },
 { outputKey: 3, label:'تقييم المخالفات' },
 { outputKey: 4, label:'الطلبات' },
 { outputKey: 5, label:'الشكوى النهائية' },
 ],"ruling-analysis": [
 { outputKey: 1, label:'منطوق الحكم' },
 { outputKey: 2, label:'أسباب الحكم' },
 { outputKey: 3, label:'تقييم العيوب' },
 { outputKey: 4, label:'خلاصة الطعن' },
 ],"legal-warning": [
 { outputKey: 1, label:'تصنيف الإنذار' },
 { outputKey: 2, label:'مسودة الإنذار' },
 { outputKey: 3, label:'الإنذار النهائي' },
 ],"exec-request": [
 { outputKey: 1, label:'تصنيف الطلب' },
 { outputKey: 2, label:'مسودة الطلب' },
 { outputKey: 3, label:'الطلب النهائي' },
 ],
};

export function extractSnippet(workflowKey: string, outputKey: number, output: unknown): string {
 if (!output) return'';
 const obj = output as Record<string, unknown>;

 if (workflowKey ==='defense-memo') {
 if (outputKey === 1) {
 const arr = obj.legalFactsSummary as string[] | undefined;
 if (arr?.length) return arr.slice(0, 2).join(' •');
 return (obj.caseType as string) ||'';
 }
 if (outputKey === 2) {
 const f = (obj.defensesFormal as unknown[])?.length ?? 0;
 const s = (obj.defensesSubstantive as unknown[])?.length ?? 0;
 const e = (obj.defensesEvidentiary as unknown[])?.length ?? 0;
 return `${f + s + e} دفع — شكلية: ${f} • موضوعية: ${s} • مستندية: ${e}`;
 }
 if (outputKey === 4) {
 const prayers = obj.finalPrayers as { requestText: string }[] | undefined;
 if (prayers?.length) return prayers.slice(0, 2).map(p => p.requestText).join(' •');
 }
 if (outputKey === 5) return ((obj.introduction as string) ||'').slice(0, 200);
 }

 if (workflowKey ==='preparing-statement-of-claims') {
 if (outputKey === 1) return `${obj.caseMainType ||''}${obj.caseSubType ?' —' + obj.caseSubType :''}`;
 if (outputKey === 2) {
 const parties = obj.parties as { name: string; role: string }[] | undefined;
 if (parties?.length) return parties.slice(0, 3).map(p => `${p.name} (${p.role})`).join(' •');
 }
 if (outputKey === 3) return (obj.subjectTitle as string) ||'';
 if (outputKey === 4) return ((obj.factsNarrative as string) ||'').slice(0, 200);
 if (outputKey === 5) {
 const texts = obj.legalTexts as { lawName: string; articleNumber: string }[] | undefined;
 if (texts?.length) return texts.slice(0, 3).map(t => `${t.lawName} م ${t.articleNumber}`).join(' •');
 }
 if (outputKey === 6) {
 const reqs = obj.principalRequests as { requestText: string }[] | undefined;
 if (reqs?.length) return reqs.slice(0, 2).map(r => r.requestText).join(' •');
 }
 if (outputKey === 7 && typeof output ==='string') return (output as string).slice(0, 200);
 }

 if (workflowKey ==='appeal-brief') return extractAppealSnippet(outputKey, output);

 if (workflowKey ==='admin-complaint') {
 if (outputKey === 1) return `${obj.complaintType ||''} — ${obj.targetAuthority ||''}`;
 if (outputKey === 2) return ((obj.factsSummary as string) ||'').slice(0, 200);
 if (outputKey === 3) {
 const v = obj.violations as { description: string }[] | undefined;
 if (v?.length) return v.slice(0, 2).map(x => x.description).join(' •');
 }
 if (outputKey === 4) {
 const r = obj.requests as string[] | undefined;
 if (r?.length) return r.slice(0, 2).join(' •');
 }
 if (outputKey === 5) return ((obj.documentText as string) ||'').slice(0, 200);
 }

 if (workflowKey ==='ruling-analysis') {
 if (outputKey === 1) {
 const points = rulingResultLines(obj.verdictPoints);
 if (points.length) return points.slice(0, 2).join(' •');
 return rulingResultText(obj.verdictSummary).slice(0, 200);
 }
 if (outputKey === 2) {
 const reasons = rulingResultLines(obj.reasoningPoints);
 return (reasons.length ? reasons : rulingResultLines(obj.keyFindings)).slice(0, 2).join(' •');
 }
 if (outputKey === 3) {
 const { findings, emptyText } = readRulingDefects(obj.defects);
 if (findings.length) return findings.slice(0, 2).map(finding => finding.description).join(' •');
 return emptyText;
 }
 if (outputKey === 4) {
 const { assessment, conclusion } = readRulingAppealResult(output);
 return [assessment, conclusion].filter(Boolean).join(' · ').slice(0, 200);
 }
 }

 if (workflowKey ==='legal-warning') {
 if (outputKey === 1) return `${obj.warningType ||''} — ${(obj.legalBasis as Record<string, string> | undefined)?.description ||''}`;
 if (outputKey === 2) {
 const pts = obj.keyPoints as string[] | undefined;
 if (pts?.length) return pts.slice(0, 2).join(' •');
 return ((obj.warningBody as string) ||'').slice(0, 200);
 }
 if (outputKey === 3) return ((obj.documentText as string) ||'').slice(0, 200);
 }

 if (workflowKey ==='exec-request') {
 if (outputKey === 1) return `${obj.requestType ||''} — ${obj.executionGrounds ||''}`.slice(0, 200);
 if (outputKey === 2) {
 const args = obj.keyArguments as string[] | undefined;
 if (args?.length) return args.slice(0, 2).join(' •');
 return ((obj.requestBody as string) ||'').slice(0, 200);
 }
 if (outputKey === 3) return ((obj.documentText as string) ||'').slice(0, 200);
 }

 for (const key of Object.keys(obj)) {
 const val = obj[key];
 if (typeof val ==='string' && val.length > 5) return val.slice(0, 200);
 if (Array.isArray(val) && val.length > 0 && typeof val[0] ==='string') return (val as string[]).slice(0, 2).join(' •');
 }
 return'تم الحفظ';
}

function extractAppealSnippet(step: number, rawOutput: unknown): string {
  const output = deepCamelize(rawOutput);
  switch (step) {
    case 1: {
      const { courtInformation } = readAppealJudgment((output as TAppealBriefOutputs[1]) ?? null);
      return courtInformation?.slice(0, 150) ?? '';
    }
    case 2: {
      const reasoning = output as TAppealBriefOutputs[2];
      const findings = readAppealFindings(reasoning ?? null);
      return firstAppealText(reasoning?.analysis, reasoning?.reasoningAnalysis, reasoning?.defectsSummary, findings[0]?.text)?.slice(0, 200) ?? '';
    }
    case 3: return readAppealItems((output as TAppealBriefOutputs[3])?.grounds).slice(0, 2).map(item => item.text).join(' • ');
    case 4: return readAppealRequests((output as TAppealBriefOutputs[4]) ?? null).slice(0, 2).map(item => item.text).join(' • ');
    case 5: return readAppealSources((output as TAppealBriefOutputs[5]) ?? null)
      .flatMap(section => [...section.articles, ...section.principles]).slice(0, 2).map(item => item.text).join(' • ');
    case 6: return firstAppealText((output as TAppealBriefOutputs[6])?.fullAppealText)?.slice(0, 200) ?? '';
    default: return '';
  }
}
