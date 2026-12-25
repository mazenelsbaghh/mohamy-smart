import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../../APIs/api';
import { useAppSelector } from '../../../hooks/reduxHooks';
import { normalizeCaseSearchText } from '../caseSearch';
import { listMemoDefenses } from './analysis/defenseMemoPage/memoDefenses';
import type { CaseDocument } from './useCaseDocuments';
import { CaseDocumentRow } from './CaseDocuments';

type Page = {data:CaseDocument[]; totalPages:number};
export default function CaseFinder({caseId,facts,onOpen}:{
  caseId:string; facts:string[]; onOpen:(doc:CaseDocument,trigger:HTMLButtonElement)=>void;
}) {
  const [input,setInput] = useState('');
  const [page,setPage] = useState(1);
  const [documents,setDocuments] = useState<Page|null>();
  const [attempt,retry] = useState(0);
  const memo = useAppSelector(s=>s.smartAnalysis);
  const term = input.trim();
  const query = normalizeCaseSearchText(term);
  useEffect(()=>{
    if (!term) return;
    const request = new AbortController();
    const timer = setTimeout(()=>{
      void api.post<{data:Page}>('/Documents/case/'+encodeURIComponent(caseId)+'/search',
        {term,page},{signal:request.signal}).then(({data})=>{
          if (!request.signal.aborted) setDocuments(Array.isArray(data.data?.data) ? data.data : null);
        }).catch(()=>{if (!request.signal.aborted) setDocuments(null);});
    },320);
    return ()=>{clearTimeout(timer);request.abort();};
  },[term,page,caseId,attempt]);
  const matches = (value:string) => normalizeCaseSearchText(value).includes(query);
  const events = query ? facts.filter(matches) : [];
  const defenses = query && memo.caseId === caseId ? listMemoDefenses(memo.outputs[2]).filter(d=>
    matches([d.defenseTitle,d.basisFromCase,d.scope,...Object.values(memo.outputs[3]?.[d.id] ?? {}).filter(v=>typeof v==='string')].join(' '))) : [];
  return <section className="case-finder" role="search" aria-label="البحث داخل ملف القضية">
    <label><Search size={18} aria-hidden/>
      <input type="search" aria-label="البحث داخل القضية" placeholder="ابحث في الوقائع والمستندات والدفوع" maxLength={160} value={input}
        onChange={event=>{const value=event.target.value;if(value.trim()!==term){setPage(1);setDocuments(undefined);}setInput(value);}}/>
    </label>
    {term && <div className="case-matches">
      {events.map((text,i)=><p key={i}><b>واقعة</b> · {text}</p>)}
      {defenses.map(d=><Link className="office-link" key={d.id} to={'/cases/'+caseId+'/document-selection/defense-memo?'+
        new URLSearchParams({resumeRun:String(memo.runId ?? caseId),resumeStep:'2',defense:d.id})}>دفع · {d.defenseTitle}</Link>)}
      {documents === undefined ? <OfficePlaceholder variant="list" label="جارٍ البحث في المستندات…" /> :
        documents === null ? <button className="office-link" type="button" onClick={()=>{setDocuments(undefined);retry(a=>a+1);}}>تعذّر البحث في المستندات. إعادة المحاولة</button> :
        <>
          {!documents.data.length && !events.length && !defenses.length && <p role="status">مفيش نتائج مطابقة. جرّب كلمة أقصر.</p>}
          {documents.data.map(doc=><CaseDocumentRow key={doc.documentId} doc={doc} onOpen={onOpen}/>)}
          {documents.totalPages>1 && <div>
            <button className="office-link" type="button" disabled={page<=1} onClick={()=>{setDocuments(undefined);setPage(page-1);}}>السابق</button>
            <span> {page} / {documents.totalPages} </span>
            <button className="office-link" type="button" disabled={page>=documents.totalPages} onClick={()=>{setDocuments(undefined);setPage(page+1);}}>التالي</button>
          </div>}
        </>}
    </div>}
  </section>;
}
