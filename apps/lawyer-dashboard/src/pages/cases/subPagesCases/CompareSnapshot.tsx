import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import {useEffect,useState} from 'react';
import api from '../../../APIs/api';
import {isWorkflowSnapshotFor,parseWorkflowSnapshotOutputs,type WorkflowSnapshotRecord} from '../../../redux/shared/workflowSnapshotUtils';
import DraftComparison from '../../../components/office/DraftComparison';
import '../../../components/office/DraftTools.css';
import {getSnapshotDraft} from './analysis/workflowSnapshotFields';

type Props = {
  snapshot:Omit<WorkflowSnapshotRecord,'outputsJson'>;
  current:object;
  caseId:string;
};
export default function CompareSnapshot({snapshot,current,caseId}:Props) {
  const [visible,setVisible] = useState(false);
  const [saved,setSaved] = useState<Record<string,unknown>|null>();
  const {id,workflowType} = snapshot;
  useEffect(()=>{
    if (!visible) return;
    const request = new AbortController();
    setSaved(undefined);
    api.get<{data:WorkflowSnapshotRecord}>('/WorkflowSnapshots/'+id,{signal:request.signal})
      .then(({data:{data}})=>{
        if (request.signal.aborted) return;
        if (!isWorkflowSnapshotFor(data,{id,caseId,workflowType})) {setSaved(null);return;}
        setSaved(parseWorkflowSnapshotOutputs(data.outputsJson));
      }).catch(()=>{if (!request.signal.aborted) setSaved(null);});
    return ()=>request.abort();
  },[caseId,id,workflowType,visible]);
  const [stepId,setStepId] = useState<string>();
  const pairs = saved && Object.entries(current).reverse().flatMap(([step,output])=>{
    if (!/^\d+$/.test(step)) return [];
    const before=getSnapshotDraft(saved[step])?.html;
    const after=getSnapshotDraft(output)?.html;
    return before && after ? [{before,after,step}] : [];
  });
  const pair = pairs?.find(item => item.step === stepId) ?? pairs?.[0];
  return <div>
    <button type="button" className="office-link min-h-11" onClick={()=>setVisible(!visible)}>
      {visible ? 'إنهاء المقارنة' : 'مقارنة بالحالية'}
    </button>
    {visible && (pair ? <><label>مقارنة نص المرحلة <select className="office-secondary" value={pair.step} onChange={e=>setStepId(e.target.value)}>
        {pairs?.map(item=><option key={item.step} value={item.step}>{Number(item.step).toLocaleString('ar-EG')}</option>)}
      </select></label><DraftComparison {...pair}/></> :
      saved === undefined ? <OfficePlaceholder variant="text" label="تحميل النسخة" /> : <p role="status">{saved === null ? 'تعذّر تحميل النص. أعد المحاولة.' : 'لا يوجد نص مسودة مشترك للمقارنة.'}</p>)}
  </div>;
}
