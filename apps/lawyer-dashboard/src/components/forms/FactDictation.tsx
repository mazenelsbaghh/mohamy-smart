import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

type Dictator = {
  lang:string; continuous:boolean; interimResults:boolean;
  start:()=>void; stop:()=>void; abort:()=>void;
  onresult:(event:{resultIndex:number; results:ArrayLike<{isFinal:boolean; 0:{transcript:string}}>})=>void;
  onerror:(event:{error:string})=>void;
  onend:()=>void;
};
type SpeechBrowser = Window & {SpeechRecognition?:new()=>Dictator; webkitSpeechRecognition?:new()=>Dictator};

export default function FactDictation({append,disabled}:{append:(value:string)=>void;disabled:boolean}) {
  const current = useRef<Dictator|null>(null);
  const [listening,setListening] = useState(false);
  const [message,setMessage] = useState('');
  const browser = window as SpeechBrowser;
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const latest = useRef(append);
  latest.current = append;
  useEffect(() => () => {
    const active = current.current;
    current.current = null;
    active?.abort();
  },[disabled]);
  useEffect(() => { if (disabled) setListening(false); },[disabled]);

  if (!Speech) return <small>للإملاء استخدم ميكروفون لوحة المفاتيح لو متاح.</small>;
  function toggle() {
    if (current.current) { current.current.stop(); return; }
    if (!Speech || disabled) return;
    try {
      const speech = new Speech();
      current.current = speech;
      speech.lang = 'ar-EG';
      speech.continuous = true;
      speech.interimResults = false;
      speech.onresult = event => {
        if (current.current !== speech) return;
        const parts = Array.from(event.results).slice(event.resultIndex).filter(r => r.isFinal);
        const text = parts.map(r => r[0].transcript.trim()).join(' ');
        if (text) { latest.current(text); setMessage('راجع الأسماء والتواريخ قبل الحفظ.'); }
      };
      speech.onerror = event => {
        if (current.current !== speech) return;
        setMessage(event.error === 'not-allowed' ? 'الميكروفون غير مسموح. تقدر تكتب الواقعة يدويًا.' : 'تعذّر التقاط الكلام. حاول مرة تانية أو اكتب النص.');
      };
      speech.onend = () => {
        if (current.current !== speech) return;
        current.current = null;
        setListening(false);
      };
      speech.start();
      setMessage('');
      setListening(true);
    } catch { current.current = null; setMessage('الإملاء غير متاح دلوقتي.'); }
  }
  return <div className="fact-voice">
    <button className="office-secondary" type="button" disabled={disabled} aria-pressed={listening} onClick={toggle}>
      {listening ? <Square size={15}/> : <Mic size={16}/>}{listening ? 'إيقاف الإملاء' : 'إملاء الواقعة'}
    </button>
    <p>المتصفح ممكن يرسل الصوت لخدمة تحويل الكلام. تجنّب إملاء معلومات سرّية.</p>
    <p role="status">{message}</p>
  </div>;
}
