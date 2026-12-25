import { extraLines, textLines } from './draftMemory';

export default function DraftComparison({before,after}: {before:string; after:string}) {
  const oldLines = textLines(before);
  const newLines = textLines(after);
  const removed = extraLines(oldLines,newLines);
  const added = extraLines(newLines,oldLines);
  return <section className="draft-comparison">
    <h3>الفروق بين النسختين</h3>
    {!removed.length && !added.length ?
      <p>{oldLines.join('\n') === newLines.join('\n') ? 'النص متطابق بدون احتساب التنسيق.' : 'تغيّر ترتيب الفقرات.'}</p>
      : <div>
        <section><strong>في السابقة فقط</strong>{removed.length ? removed.map((text,i) => <p key={i}>{text}</p>) : <p>—</p>}</section>
        <section><strong>في الحالية فقط</strong>{added.length ? added.map((text,i) => <p key={i}>{text}</p>) : <p>—</p>}</section>
      </div>}
  </section>;
}
