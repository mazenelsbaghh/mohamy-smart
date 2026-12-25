import { useEffect, useState } from 'react';

export default function WaitStatus({ queued }: { queued?: boolean }) {
  const [start] = useState(Date.now);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  return <p aria-live="off">{queued ? 'في قائمة الانتظار' : 'في انتظار النتيجة'} · {seconds.toLocaleString('ar-EG')} ثانية
    {seconds >= 45 && ' · بعض الطلبات تستغرق عدة دقائق. تقدر تفتح ملف القضية لاحقًا لمتابعة الطلب الحالي.'}</p>;
}
