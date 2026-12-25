import { useState } from 'react';
import { paths, estimate, type Progress, type Route } from '../../shared-utils/src/pricing';
import './PointEstimate.css';

const number = (n: number) => n.toLocaleString('ar-EG');
export function PointEstimate({ route, balance, ...progress }: Progress & { route?: string; balance?: number }) {
  const [choice, choose] = useState<Route>('defense-memo');
  const [count, setCount] = useState('4');
  if (route && !Object.hasOwn(paths, route)) return null;
  const current = (route || choice) as Route;
  const result = estimate(current, Number(count), progress);
  const variable = current === 'defense-memo' && progress.pendingDefenses === undefined && result.generation > 0;
  const valid = !variable || (Number.isSafeInteger(Number(count)) && Number(count) > 0 && Number(count) <= 999);
  return <section className="point-estimate" aria-label="حاسبة النقاط">
    <div className="point-inputs">
      {!route && <label>تقدير تكلفة مسار كامل
        <select value={current} onChange={e => choose(e.target.value as Route)}>
          {Object.entries(paths).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      {variable && <label>عدد الدفوع المتوقع
        <input type="text" inputMode="numeric" maxLength={3} value={count} aria-invalid={!valid}
          onChange={e => setCount(e.target.value.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))))}/>
      </label>}
    </div>
    <div aria-live="polite" aria-atomic="true">
      {!valid ? <p>أدخل عدد الدفوع من ١ إلى ٩٩٩.</p> : <>
        <strong>{route ? 'المتبقي لتشغيل المسار كاملًا' : 'التكلفة التقديرية'} · {number(result.total)} نقطة</strong>
        <p>التوليد {number(result.generation)}{current === 'defense-memo' && ' · تحليل الدفوع ' + number(result.defenses)} · مراجعة التعارضات {number(result.review)}</p>
        {balance != null && <p>الرصيد {number(balance)} نقطة · {balance >= result.total
          ? 'المتوقع بعد التشغيل ' + number(balance - result.total)
          : 'ينقصك نحو ' + number(result.total - balance) + ' نقطة لإكمال المسار'}</p>}
      </>}
    </div>
    <small>{variable && 'العدد للتقدير فقط ويتغيّر حسب الدفوع المختارة. '}تُخصم نقطة لكل توليد ناجح. فحص اكتمال الوقائع وإعادة التوليد بنقطة لكل مرة ناجحة خارج التقدير.</small>
  </section>;
}

export { benefits } from '../../shared-utils/src/pricing';
