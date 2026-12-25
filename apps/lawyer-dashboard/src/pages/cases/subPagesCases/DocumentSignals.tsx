import { useState } from 'react';
import { documentSignals, normalizeDigits } from './extractSignals';

export default function DocumentSignals({text}:{text:string}) {
  const [status,setStatus] = useState('');
  const lines = text.split(/\r?\n/);
  const normalized = lines.map(normalizeDigits);
  const groups = documentSignals(text);
  if (!groups.length) return null;
  return <section className="document-signals">
    <h3>بيانات مقترحة من النص</h3>
    <p>طابق كل اقتراح مع الأصل واضغط عليه للنسخ. مش هنغيّر بيانات القضية تلقائيًا.</p>
    {groups.map(group => <div key={group.label}><strong>{group.label}</strong>
      {group.items.map(item => <div key={item}>
        <button type="button" className="office-secondary" onClick={async ()=>{
        try {await navigator.clipboard.writeText(item);setStatus('تم نسخ ' + item);}
        catch {setStatus('تعذّر النسخ. حدّد النص وانسخه يدويًا.');}
      }}>{item}</button>
        <small className="block">{lines[normalized.findIndex(line => line.includes(item))]}</small>
      </div>)}
    </div>)}
    <p role="status">{status}</p>
  </section>;
}
