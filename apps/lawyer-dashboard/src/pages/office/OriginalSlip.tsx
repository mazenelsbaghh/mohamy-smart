import { useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { Original } from './registerData';
import { dateLabel } from './officeQueue';

export function OriginalSlip({doc}:{doc:Original}) {
  const ref=useRef<HTMLDivElement>(null);
  const url=new URL('/office?view=originals&record='+doc.id,location.origin);
  return <>
    <button className="office-link" onClick={()=>{
      const frame=document.createElement('iframe');
      frame.style.cssText='position:fixed;width:0;height:0;border:0';
      frame.title='إقرار مستند';
      document.body.append(frame);
      const target=frame.contentDocument;
      if(!target || !ref.current) {frame.remove();return;}
      target.documentElement.dir='rtl';
      target.body.style.cssText='margin:3cm 2cm;font:16pt/2 sans-serif;overflow-wrap:anywhere';
      target.body.append(ref.current.cloneNode(true));
      frame.contentWindow?.addEventListener('afterprint',()=>frame.remove(),{once:true});
      frame.contentWindow?.print();
      setTimeout(()=>frame.remove(),120000);
    }}>طباعة إقرار وQR</button>
    <div hidden><div ref={ref}>
      <h1>{doc.returned?'إقرار تسليم أصل':'إقرار استلام أصل'}</h1>
      <h2>{doc.title} · {doc.clientName}</h2>
      <p>استلم المكتب الأصل من {doc.fromName} يوم {dateLabel(doc.received)}.</p>
      {doc.returned && <p>تسلّم الأصل {doc.recipient} يوم {dateLabel(doc.returned)}.</p>}
      <p>التوقيع ................................</p>
      <hr/><QRCodeSVG value={url.href} size={148} marginSize={4}/><p>مرجع المكتب · {doc.id}</p>
    </div></div>
  </>;
}
