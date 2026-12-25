import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import api from '../../APIs/api';
import { useAppSelector } from '../../hooks/reduxHooks';
import type { AiJob } from '../../redux/aiJobs/aiJobsSlice';
import { WORKFLOW_STEP_METADATA } from '../../redux/aiJobs/workflowJobMetadata';
import { getWorkflowCatalogItem } from '../../pages/cases/subPagesCases/analysis/workflowCatalog';

type Tracked = Pick<AiJob, 'id'|'caseId'|'stepType'> & {since:number; path:string};
type Notice = Tracked & {failed:boolean};

export default function CaseJobNotices() {
  const owner = useAppSelector(s=>s.auth.user?.userId);
  return owner ? <Monitor key={owner}/> : null;
}

// Follow jobs already seen in this session. Never hydrate another case's results into the active store.
function Monitor() {
  const {pathname} = useLocation();
  const jobs = useAppSelector(s=>s.aiJobs.jobs);
  const parallel = useAppSelector(s=>s.aiJobs.defenseAnalysisJobs);
  const pending = useRef(new Map<string,Tracked>());
  const [notices,setNotices] = useState<Notice[]>([]);
  useEffect(()=>{
    setNotices(list=>list.filter(n=>n.path !== pathname));
  },[pathname]);
  useEffect(()=>{
    function observe(job:AiJob, allowStart:boolean) {
      const route = WORKFLOW_STEP_METADATA[job.stepType]?.workflowId;
      if (!route || !job.caseId || !job.id) return;
      const path = '/cases/'+encodeURIComponent(job.caseId)+'/document-selection/'+route;
      const item = pending.current.get(job.id);
      if (job.status === 'Queued' || job.status === 'Processing') {
        if (allowStart && !item) pending.current.set(job.id,{id:job.id,caseId:job.caseId,stepType:job.stepType,since:Date.now(),path});
      } else if (item && item.caseId === job.caseId) {
        pending.current.delete(job.id);
        if (pathname === path) return;
        setNotices(list=>[...list.filter(n=>n.path !== path),{...item,failed:job.status!=='Completed'}]);
      }
    }
    for (const job of [...Object.values(jobs),...Object.values(parallel)]) if (job) observe(job,true);
    const request = new AbortController();
    let polling = false;
    async function check() {
      if (polling || !navigator.onLine) return;
      polling = true;
      const cases = new Set<string>();
      for (const job of pending.current.values()) {
        if (Date.now()-job.since > 7200000) pending.current.delete(job.id);
        else if (pathname !== job.path) cases.add(job.caseId);
      }
      try {
        for (const id of cases) {
          if (request.signal.aborted) break;
          try {
            const result = await api.get<{data:AiJob[]}>('/cases/'+encodeURIComponent(id)+'/ai-jobs',{signal:request.signal});
            if (request.signal.aborted) break;
            for (const job of result.data.data) if (pending.current.has(job.id)) observe(job,false);
          } catch { /* Retry on the next interval. */ }
        }
      } finally { polling=false; }
    }
    const timer = window.setInterval(check,12000);
    return ()=>{request.abort();clearInterval(timer);};
  },[jobs,parallel,pathname]);
  return <div role="status">
    {notices.filter(n=>n.path!==pathname).map(n=>{
      const dismiss = ()=>setNotices(list=>list.filter(v=>v.id!==n.id));
      const meta = WORKFLOW_STEP_METADATA[n.stepType];
      const title = meta && getWorkflowCatalogItem(meta.workflowId)?.screenTitle;
      return <div className="case-job-notice" key={n.id}>
        <span>{n.failed ? 'تعذّر تجهيز المرحلة' : 'انتهى تجهيز المرحلة'} · {title}</span>
        <Link to={n.path} onClick={dismiss} className="office-link">{n.failed ? 'راجع السبب' : 'راجع النتيجة'}</Link>
        <button type="button" aria-label="إغلاق الإشعار" onClick={dismiss}><X size={18}/></button>
      </div>;
    })}
  </div>;
}
