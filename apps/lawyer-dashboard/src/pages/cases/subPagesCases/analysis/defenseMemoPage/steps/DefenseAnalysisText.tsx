import type { TDefenseMemorandum } from '../../../../../../redux/shared/workflowTypes';

export default function DefenseAnalysisText({ analysis }: { analysis: TDefenseMemorandum }) {
 const defenseDetailNotes = [
   ['ربط النصوص بالوقائع', analysis.linkingTextsToFacts],
   ['الحجج المضادة والرد', analysis.counterArgumentsAndResponse],
   ['الأثر القانوني للقبول', analysis.legalEffectOfAcceptance],
   ['نقاط القوة والمخاطر', analysis.strengthsAndRisks],
   ['سبب عدم توافر النصوص القانونية', analysis.legalTextsUnavailableReason],
   ['سبب عدم توافر السوابق القضائية', analysis.cassationPrecedentsUnavailableReason],
 ].filter(([, note]) => Boolean(note?.trim()));
 return (
   <div className="office-memo-review">
     {analysis.introduction && <section><h4>التأصيل القانوني</h4><p>{analysis.introduction}</p></section>}
     {analysis.factualBasis && <section><h4>الأساس الواقعي</h4><p>{analysis.factualBasis}</p></section>}
     {analysis.legalApplication && <section><h4>التطبيق على القضية</h4><p>{analysis.legalApplication}</p></section>}
     {defenseDetailNotes.map(([label, note]) => <section key={label}><h4>{label}</h4><p>{note}</p></section>)}
     {(analysis.legalTextsFull?.length > 0 || analysis.cassationPrecedentsFull?.length > 0) && (
       <section className="office-memo-details">
         <h4>النصوص القانونية والسوابق القضائية</h4>
         <ul>
           {analysis.legalTextsFull?.map((item, idx) => (
             <li key={`law-${idx}`}><strong>{item.lawName} · المادة {item.articleNumber}</strong><p>{item.fullText}</p></li>
           ))}
           {analysis.cassationPrecedentsFull?.map((item, idx) => (
             <li key={`precedent-${idx}`}>
               <strong>طعن {item.appealNumber} لسنة {item.judicialYear} · {item.sessionDate}</strong><p>{item.fullText}</p>
             </li>
           ))}
         </ul>
       </section>
     )}
   </div>
 );
}
