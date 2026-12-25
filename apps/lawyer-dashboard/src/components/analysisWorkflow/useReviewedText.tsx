import { useState, useContext } from 'react';
import { ReviewContext, useReviewLock, fieldEdits, planReview, replaceRanges } from './reviewState';

export function useReviewedText(original: string, final = false, appliedReview?: string | null) {
  const server = useContext(ReviewContext);
  const locked = useReviewLock();
  const row = server?.run;
  const reviewId = row?.decisions && row.updatedAt ? row.id + '/' + row.updatedAt : undefined;
  const identity = JSON.stringify([original, row?.id, row?.report, row?.decisions]);
  const [choice, choose] = useState<{ identity: string; ignored: number[]; checked: boolean }>();
  const { ignored, checked } = choice?.identity === identity ? choice : { ignored: [] as number[], checked: false };
  const frozen = final || (!!reviewId && appliedReview === reviewId);
  const result = planReview(original, frozen ? null : server, ignored);
  const fields = frozen ? [] : fieldEdits(result.text);
  const text = replaceRanges(result.text, fields);
  const confirm = !!(result.missing.length || result.repeated.size || ignored.length);
  const preview = text !== original || confirm || result.conflicts.size ? (
    <section className="office-panel my-3 text-start break-words" aria-label="معاينة نص التصدير">
      <h3 className="font-bold">معاينة نص التصدير بعد المراجعة</h3>
      {!!result.conflicts.size && <p className="stage-warning" role="alert">تصحيحات متداخلة. ألغِ التصحيح الزائد أو عدّل النص بنفسك قبل الاعتماد والتنزيل.</p>}
      {!!result.missing.length && <p role="alert">مقتطف غير مطابق. راجع موضعه وعدّل النص يدويًا.</p>}
      {!frozen && row?.report?.findings.map(({quote}, i) => {
        const decision = row.decisions?.[i];
        if (!decision || !['replace','omit'].includes(decision.action)) return null;
        const skipped = ignored.includes(i);
        return <div key={i} className="my-3 border-b pb-2">
          <p>قبل التعديل · {quote}</p>
          <p>{skipped ? 'تُرك للتعديل اليدوي' : result.conflicts.has(i) ? 'متداخل' : result.missing.includes(i)
            ? 'غير موجود' : decision.action === 'omit' ? 'حذف المقتطف' : 'بعد التعديل · ' + decision.value}</p>
          {result.repeated.has(i) && <strong>ينطبق على {result.repeated.get(i)?.toLocaleString('ar-EG')} مواضع</strong>}
          <button type="button" className="office-link block min-h-11" onClick={() => choose({identity, checked:false,
            ignored: skipped ? ignored.filter(n => n !== i) : [...ignored, i]})}>
            {skipped ? 'إعادة تطبيق التصحيح' : 'إلغاء هذا التصحيح والتعديل يدويًا'}
          </button>
        </div>;
      })}
      <div className="whitespace-pre-wrap">{text}</div>
      {confirm && !result.conflicts.size && <label className="flex gap-2 items-center min-h-11">
        <input type="checkbox" checked={checked} onChange={e => choose({identity, ignored, checked: e.target.checked})}/>
        راجعت كل المواضع والتعديلات اليدوية وأوافق على النص أعلاه
      </label>}
    </section>
  ) : null;
  return { text, reviewId, passes: [result.edits, fields], preview,
    locked: !text.trim() || (!final && (locked || !!result.conflicts.size || (confirm && !checked))) };
}
