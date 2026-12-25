import { useState } from 'react';
import type { ReviewDecision, useServerWorkflow } from '../../hooks/useServerWorkflow';
import { OfficeButton } from '../office/OfficeUI';

const choices = [
  ['confirm', 'أؤكد النص'],
  ['omit', 'استبعد المقتطف'],
  ['replace', 'اكتب التصحيح'],
] as const;

export function SmartReview({ server }: { server: ReturnType<typeof useServerWorkflow> }) {
  const { run, submit, busy } = server;
  const [answers, setAnswers] = useState<Record<number, ReviewDecision>>({});
  if (run?.state !== 'Review' || !run.report) return null;

  const { findings } = run.report;
  const valid = findings.every((_, i) => answers[i] &&
    (answers[i].action !== 'replace' || answers[i].value?.trim()));

  return <section className="min-w-0 break-words" dir="rtl">
    <h3 className="font-bold">مراجعة التعارضات</h3>
    <p className="my-2">حدّد ما تريد تأكيده أو استبعاده أو تصحيحه. اعتماد الإجابات دون خصم إضافي.</p>
    {findings.map(({ quote, reason, question }, i) => {
      const value = answers[i];
      const choose = (answer: ReviewDecision) => setAnswers(old => ({ ...old, [i]: answer }));
      return <fieldset key={i} disabled={busy} className="my-4 border rounded-xl p-4 min-w-0">
        <legend className="font-semibold">{i + 1}. {question}</legend>
        <blockquote className="border-s-4 ps-3 my-2 break-words">{quote}</blockquote>
        <p className="text-sm mb-3">{reason}</p>
        <div className="flex flex-wrap gap-4">
          {choices.map(([action, label]) =>
            <label key={action} className="flex gap-2 items-center">
              <input type="radio" name={'finding-' + i} checked={value?.action === action}
                onChange={() => choose({ action })} />{label}
            </label>)}
        </div>
        {value?.action === 'replace' && <textarea className="mt-3 p-2 border rounded-lg w-full"
          aria-label={'التصحيح للسؤال ' + (i + 1)} maxLength={2000} value={value.value ?? ''}
          onChange={e => choose({ action: 'replace', value: e.target.value })} />}
      </fieldset>;
    })}
    <OfficeButton disabled={busy || !valid} onClick={() => void submit('decisions', findings.map((_, i) => answers[i]))}>
      {run.step === 99 ? 'اعتماد الإجابات' : 'اعتماد الإجابات ومتابعة الصياغة'}
    </OfficeButton>
  </section>;
}
