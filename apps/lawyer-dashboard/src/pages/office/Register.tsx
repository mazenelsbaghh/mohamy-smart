import { Collections } from './Collections';
import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useReducer, useState } from 'react';
import { OriginalSlip } from './OriginalSlip';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { LedgerForm, type Edit } from './LedgerTools';
import Finance from '../clients/tabs/FinancialsTab';
import { useOfficeData } from '../../hooks/useOfficeData';
import { OfficeButton, OfficeSearch } from '../../components/office/OfficeUI';
import { normalizeCaseSearchText } from '../cases/caseSearch';
import { dateLabel, numberLabel } from './officeQueue';
import { titles, type Action, type ClientRef, type Register as Data, type Section } from './registerData';
import RegisterDialog from './RegisterDialog';
import './OfficeBoard.css';
import './Register.css';

const labels = { money: 'الأتعاب والخزينة', contacts: 'التواصل والطلبات', originals: 'أصول المستندات' };


function FileLink({ id }: { id?: string }) {
  return id && <Link className="office-link" to={'/cases/' + id}>فتح القضية ←</Link>;
}

export default function Register({ collections, section, client, changed, focus, record, readOnly: locked }: {
  collections?:boolean;section: Section; client?: ClientRef; changed?: () => void; focus?: string; record?:string; readOnly?:boolean;
}) {
  const [revision, refresh] = useReducer(n => n+1,0);
  const [query, search] = useState(record || '');
  const [action, create] = useState<Action>();
  const [change, edit] = useState<Edit>();
  const [only, select] = useState(focus);
  const response = useOfficeData<Data>('register/' + section + (client ? '?client=' + client.clientId : ''), revision);
  const data = response?.data;
  const { canWrite } = useOfficeAccess();
  const readOnly = locked || !canWrite;
  const [opened, setOpened] = useState('');
  useEffect(() => {
    if (readOnly || !focus || !data || focus === opened) return;
    const fee = data.fees.find(f => f.id === focus);
    const doc = data.originals.find(o => o.id === focus);
    if (fee && fee.paid < fee.amount) create({kind:'pay',fee});
    if (doc && !doc.returned) create({kind:'return',doc});
    setOpened(focus);
  }, [focus,data,opened,readOnly]);

  const q = normalizeCaseSearchText(query);
  const matches = (...values: string[]) => !q || normalizeCaseSearchText(values.join(' ')).includes(q);
  const chosen = data?.fees.find(f => f.id === only);
  const fees = data?.fees.filter(f => (!only || f.agreementId === chosen?.agreementId) && matches(f.title, f.clientName)) || [];
  const originals = data?.originals.filter(o => (!only || o.id === only) && matches(o.id,o.clientName, o.title, o.fromName, o.location, o.recipient || '')) || [];
  const contacts = data?.contacts.filter(c => matches(c.clientName, c.summary, c.channel)) || [];
  const ledger = data?.ledger.filter(e => (!only || e.clientId === chosen?.clientId) && matches(e.description,e.id,e.clientName || 'المكتب')) || [];
  const primary = section === 'money' ? 'fees' : section;
  return <section className="office-panel reg-panel">
    <div className="reg-header"><h2>{collections ? 'متابعة التحصيل' : labels[section]}</h2>
      {!client && section==='money' && <Link className="office-link" to={collections?'/office?view=money':'/office?view=collections'}>{collections?'كل الحسابات':'متابعة التحصيل'} ←</Link>}<div className="ops-actions">
      {!collections && !readOnly && section === 'money' && <OfficeButton secondary onClick={() => create({ kind:'cash' })}>حركة خزينة</OfficeButton>}
      {!collections && !readOnly && <OfficeButton icon={Plus} onClick={() => create({ kind:primary })}>{titles[primary]}</OfficeButton>}
    </div></div>
    {client && <AccessNotice/>}
    {!response ? <OfficePlaceholder variant="table" label="جارٍ التحميل…" /> : !data?.fees ? <button className="office-link" onClick={refresh}>تعذّر التحميل · إعادة المحاولة</button> :
      <>
        {only && <button type="button" onClick={() => select(undefined)} className="office-link">كل السجلات ←</button>}
        <OfficeSearch label="ابحث بالاسم أو البيان" value={query} onChange={search}/>
        {(q || only) && <small>الأرقام والنتائج حسب التصفية الحالية.</small>}
        {collections && <Collections fees={fees} pay={fee=>create({kind:'pay',fee})}/>}
        {!collections && section === 'money' && <Finance readOnly={readOnly} fees={fees} ledger={ledger} name={client?.clientName} create={create} edit={edit} revision={revision} all={!q && !only && !client}/>}
        {section === 'originals' && <>
          <h3>في عهدة المكتب · {numberLabel(originals.filter(o => !o.returned).length)}</h3>
          {!originals.length && <p>لا توجد أصول مطابقة.</p>}
          {originals.map(o => <article key={o.id} className="reg-line">
            <div><strong>{o.title} · {o.clientName}</strong>
              <p>استلمناه من {o.fromName} يوم {dateLabel(o.received)} · {o.location}</p>
              {o.returned ? <p>تسلّمه {o.recipient} يوم {dateLabel(o.returned)}</p> : o.due && <p>موعد الرد · {dateLabel(o.due)}</p>}
            </div>
            <FileLink id={o.caseId}/><OriginalSlip doc={o}/>
            {!readOnly && !o.returned && <OfficeButton secondary onClick={() => create({ kind:'return', doc:o })}>رد الأصل</OfficeButton>}
          </article>)}
        </>}
        {section === 'contacts' && <>
          {!contacts.length && <p>لا توجد اتصالات أو طلبات مسجّلة هنا.</p>}
          {contacts.map(c => <article key={c.id} className="reg-line">
            <div><strong>{c.channel} · {c.clientName} · {dateLabel(c.day)}</strong>
              <p>{c.summary}</p>
              {c.followUp && <Link className="office-link" to="/office">{c.completedAt ? 'تمت المتابعة' : 'مهمة متابعة · ' + dateLabel(c.followUp.slice(0,10))}</Link>}
            </div><FileLink id={c.caseId}/>
          </article>)}
        </>}
      </>}
    {change && <LedgerForm edit={change} close={() => edit(undefined)} saved={() => {edit(undefined);refresh();changed?.();}}/>}
    {action && <RegisterDialog action={action} client={client} ledger={data?.ledger ?? []} close={() => create(undefined)}
      saved={() => { create(undefined); refresh(); changed?.(); search(''); select(undefined); }}/>}
  </section>;
}
