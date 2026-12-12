import { useRef, useState } from 'react';
import { BookOpen, Minus, Plus, X } from 'lucide-react';

type Props = { title: string; read: () => string; image?: string };

export default function OfficeReader({ title, read, image }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [size, setSize] = useState(21);
  return <>
    <button type="button" className="office-link office-read" aria-haspopup="dialog" onClick={() => {
      setText(read());
      dialog.current?.showModal();
    }}><BookOpen size={19} aria-hidden/>وضع القراءة</button>
    <dialog className="office-reader" ref={dialog} aria-label={title} onClose={() => setText('')}>
      <header>
        <strong>{title}</strong>
        <button type="button" aria-label="تكبير الخط" disabled={size >= 33} onClick={() => setSize(size + 2)}><Plus/></button>
        <button type="button" aria-label="تصغير الخط" disabled={size <= 17} onClick={() => setSize(size - 2)}><Minus/></button>
        <button type="button" aria-label="إغلاق وضع القراءة" onClick={() => dialog.current?.close()}><X/></button>
      </header>
      <div className="office-reading-sheet">
        {image && <img src={image} alt="أصل المستند"/>}
        <article tabIndex={0} style={{ fontSize: size }}>{text || 'لا يوجد نص في هذه الصفحة.'}</article>
      </div>
    </dialog>
  </>;
}
