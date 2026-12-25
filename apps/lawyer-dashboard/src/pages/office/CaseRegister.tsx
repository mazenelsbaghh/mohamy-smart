import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { useReducer, useState } from 'react';
import { Link } from 'react-router-dom';
import RegisterDialog from './RegisterDialog';
import { money, type ClientRef, type FileRef, type Action } from './registerData';
import { Measures } from './Measures';
import { dateLabel, numberLabel } from './officeQueue';
import { useOfficeData } from '../../hooks/useOfficeData';
import './Register.css';

export default function CaseRegister({ client, file, changed }: { client: ClientRef; file: FileRef; changed: () => void }) {
  const [action, create] = useState<Action>();
  const [revision, refresh] = useReducer(n => n+1,0);
  const summary = useOfficeData<{ agreed: number; paid: number; originals: number; contactDay?: string; lastContact?: string }>(
    'cases/' + file.id + '/summary', revision);
  const { canWrite } = useOfficeAccess();
  const info = summary?.data;
  const timeline = useOfficeData<{day:string;kind:string;description:string}[]>('cases/'+file.id+'/timeline',revision)?.data;
  return <section className="office-panel reg-case">
    <div className="reg-header"><h2>متابعة الموكل</h2>
      <Link className="office-link" to={'/clients/' + client.clientId + '?tab=accounts'}>حسابات {client.clientName} ←</Link>
    </div>
    {summary && !info && <button className="office-link" onClick={refresh}>تعذّر تحميل ملخص الموكل · إعادة المحاولة</button>}
    {info && (info.agreed > 0 || info.originals > 0) && <Measures items={[
      ['أتعاب القضية', money(info.agreed)], ['المتبقي', money(info.agreed - info.paid)], ['الأصول في المكتب', numberLabel(info.originals)],
    ]}/>}
    {info?.contactDay && <p className="reg-contact">آخر تواصل · {dateLabel(info.contactDay)} · {info.lastContact}</p>}
    <AccessNotice/>
    {canWrite && <div className="ops-actions">
      <button className="office-link" onClick={() => create({ kind:'fees' })}>اتفاق أتعاب</button>
      <button className="office-link" onClick={() => create({ kind:'contacts' })}>تسجيل تواصل</button>
      <button className="office-link" onClick={() => create({ kind:'originals' })}>استلام أصل</button>
    </div>}
    {!!timeline?.length && <section><h3 className="font-bold mt-4">سجل القضية</h3>
      {timeline.map((e,i) => <div key={i} className="reg-line"><b>{dateLabel(e.day)} · {e.kind}</b><span>{e.description}</span></div>)}
    </section>}
    {action && <RegisterDialog client={client} file={file} action={action}
      ledger={[]} close={() => create(undefined)} saved={() => { create(undefined); refresh(); changed(); }}/>}
  </section>;
}
