import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useState, useEffect, useRef, type MouseEvent } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { Pagination,useDisclosure } from '@heroui/react';
import { ClientPhone } from './ClientPhone';
import { ArrowLeft, ContactRound, Eye } from 'lucide-react';
import { OfficeHeader,OfficeButton,OfficeContext,OfficeSearch } from '../../components/office/OfficeUI';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useDirectorySearchParams } from '../../hooks/useDirectorySearchParams';
import { useDirectoryRowFocus } from '../../hooks/useDirectoryRowFocus';
import usePageTitle from '../../hooks/usePageTitle';
import AddNewClientForm from'../../components/forms/AddNewClientForm';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import thunkGetAllClients from'../../redux/clients/thunk/thunkGetAllClients';
import type { TClient } from '../../types/types';
import type { CaseClientOrigin } from '../cases/caseFileNavigation';
import { clientSearchDirection, compactClientPhone, normalizeClientSearch } from './clientSearch';
import './Clients.css';
import '../../components/office/OfficeRecordTable.css';

type ClientDirectoryAction = 'file' | 'case' | 'name';
let lastOpenedClient: { userId: string; locationKey: string; clientId: string; action: ClientDirectoryAction } | undefined;

function LinkedCase({ client, prefix, directorySearch, onOpen }: {
 client: TClient;
 prefix: string;
 directorySearch: string;
 onOpen: (event: MouseEvent<HTMLAnchorElement>, clientId: string, action: ClientDirectoryAction) => void;
}) {
 const id = client.linkedCase?.id ?? client.caseId;
 if (!id) return '—';
 const linked = client.linkedCase;
 const caseClientOrigin: CaseClientOrigin = { kind: 'directory', clientId: client.id, directorySearch };
 return <Link className="client-record-link" to={'/cases/' + id} state={{ caseClientOrigin }}
   data-client-case={client.id} onClick={event => onOpen(event, client.id, 'case')}
   aria-label={linked ? 'فتح ' + linked.title : 'فتح القضية'}>
   {linked?.number ? prefix + ' ' + linked.number : 'فتح القضية'}
 </Link>;
}

const Clients = () => {

  usePageTitle('الموكلون');
 const dispatch = useAppDispatch();
 const { clients, totalPages, totalRecords, loading } = useAppSelector((state) => state.clients);
 const lawyerId = useAppSelector(state => state.auth.user?.userId);
 const { key: locationKey, search: directorySearch, state } = useLocation();
 const navigationType = useNavigationType();
 const reopenedClient = navigationType === 'POP' && lastOpenedClient?.locationKey === locationKey && lastOpenedClient.userId === lawyerId
   ? lastOpenedClient : undefined;
 const returnClientId = reopenedClient?.clientId ?? (typeof state?.returnClientId === 'string' ? state.returnClientId : undefined);
 const returnAction = reopenedClient?.action ?? state?.returnClientAction;
 const directoryRef = useRef<HTMLDivElement>(null);
 const [readyForReturn, setReadyForReturn] = useState<string>();
 const [params, updateParams] = useDirectorySearchParams();
 const requestedPage = Number(params.get('page'));
 const activePage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
 const searchQuery = params.get('q') ?? '';
 const selectedId = params.get('client');
 const query = useDebouncedSearch(searchQuery);
 const queryIsCurrent = searchQuery.trim() === query;
 const [refreshVersion, setRefreshVersion] = useState(0);
 const [createdClient, setCreatedClient] = useState<Pick<TClient, 'id' | 'clientName'>>();
 const { isOpen, onOpen, onClose } = useDisclosure();
 useEffect(() => {
   if (params.get('add') === '1') onOpen();
   if (params.has('add')) updateParams(next => next.delete('add'), true);
 }, [params, updateParams, onOpen]);
 const pendingSearch = searchQuery.trim().toLowerCase();
 const pendingPhoneSearch = normalizeClientSearch(pendingSearch);
 const filteredClients = queryIsCurrent ? clients : clients.filter(client => {
   const phone = client.phoneNumber ?? '';
   return client.clientName.toLowerCase().includes(pendingSearch) || phone.includes(pendingSearch) ||
     compactClientPhone(phone).includes(pendingPhoneSearch);
 });

 useEffect(() => {
   if (!lawyerId || !queryIsCurrent) return;
   let current = true;
   const request = dispatch(thunkGetAllClients({ pageNumber: activePage, pageSize: 10, searchQuery: query, lawyerId }));
   void request.then(action => {
     if (!current || !thunkGetAllClients.fulfilled.match(action)) return;
     const lastPage = Math.max(1, action.payload?.totalPages || 1);
     if (activePage <= lastPage) {
       if (returnClientId) setReadyForReturn(locationKey);
       return;
     }
     updateParams(next => {
       if (Number(next.get('page')) !== activePage || (next.get('q') ?? '').trim() !== query) return;
       if (lastPage > 1) next.set('page', String(lastPage));
       else next.delete('page');
     }, true, returnClientId ? { returnClientId, returnClientAction: returnAction } : undefined);
   });
   return () => { current = false; request.abort(); };
 }, [activePage, dispatch, lawyerId, query, queryIsCurrent, refreshVersion, updateParams, returnClientId, returnAction, locationKey]);

 const returnClientAttribute = returnAction === 'case' ? 'data-client-case' : returnAction === 'name' ? 'data-client-name' : 'data-client-open';
 const returnedClient = returnClientId && loading === 'succeeded' && readyForReturn === locationKey ? CSS.escape(returnClientId) : undefined;
 useDirectoryRowFocus(directoryRef, locationKey,
   returnedClient ? `a[${returnClientAttribute}="${returnedClient}"]` : undefined,
   returnedClient && returnAction === 'name' ? `a[data-client-open="${returnedClient}"]` : undefined);

 const rememberOpenedClient = (event: MouseEvent<HTMLAnchorElement>, clientId: string, action: ClientDirectoryAction = 'file') => {
   if (lawyerId && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
     lastOpenedClient = { userId: lawyerId, locationKey, clientId, action };
   }
 };

 const changeSearch = (value: string) => {
   setCreatedClient(undefined);
   updateParams(next => {
     if (value) next.set('q', value);
     else next.delete('q');
     next.delete('page');
     next.delete('client');
   }, true);
 };
 const changePage = (page: number) => {
   setCreatedClient(undefined);
   updateParams(next => {
     if (page > 1) next.set('page', String(page));
     else next.delete('page');
     next.delete('client');
   });
 };
 const handleClientCreated = (client?: TClient) => {
   setCreatedClient(client?.id ? { id: client.id, clientName: client.clientName } : undefined);
   setRefreshVersion(version => version + 1);
 };
 const selected = filteredClients.find(client => client.id === (selectedId ?? returnClientId)) ?? filteredClients[0];
 const directoryState = { clientDirectorySearch: directorySearch };
 return <section className="office-page clients-list office-reference-frame">
   <OfficeHeader title="الموكلون" trail="الموكلون والمتابعة" action={<OfficeButton icon={ArrowLeft} className="client-add" onClick={onOpen}>إضافة موكل</OfficeButton>}/>
   <div className="office-split">
   <div className="office-panel office-directory" ref={directoryRef} tabIndex={-1} role="region" aria-label="بحث الموكلين ونتائجه">
    <OfficeSearch value={searchQuery} onChange={changeSearch} label="ابحث باسم الموكل أو رقم هاتفه" compactPlaceholder="اسم الموكل أو رقم الهاتف" inputDirection={clientSearchDirection(searchQuery)}/>
    {queryIsCurrent && loading === 'succeeded' && <p className="office-count" role="status">إجمالي النتائج {totalRecords.toLocaleString('ar-EG')}{totalPages > 1 && <> · صفحة {activePage.toLocaleString('ar-EG')} من {totalPages.toLocaleString('ar-EG')}</>}</p>}
    {createdClient && <section className="office-choice-notice client-save-notice" aria-label="الموكل الجديد">
      <p role="status">تم حفظ بيانات <strong>{createdClient.clientName}</strong></p>
      <Link className="office-secondary" to={'/clients/' + createdClient.id} state={directoryState}
        onClick={event => rememberOpenedClient(event, createdClient.id)}>فتح ملف الموكل</Link>
    </section>}
    {loading==='failed' ? <button type="button" className="office-link" onClick={()=>setRefreshVersion(version=>version+1)}>تعذّر تحميل الموكلين · إعادة المحاولة</button> :
    loading!=='succeeded' ? <OfficePlaceholder variant="table" label="جارٍ تحميل الموكلين…" /> : (
      <div className="office-table-scroll client-directory-table office-records">
        <table role="table" className="office-table client-list-table office-record-table" aria-label="قائمة الموكلين">
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">اسم الموكل</th><th role="columnheader" scope="col">رقم الهاتف</th>
            <th role="columnheader" scope="col">قضية مرتبطة</th><th role="columnheader" scope="col"><span className="sr-only">الإجراءات</span></th>
          </tr></thead>
          <tbody role="rowgroup">{filteredClients.map(client => (
            <tr role="row" key={client.id} data-preview={selected?.id === client.id}>
              <td role="cell" className="office-record-name">
                <Link className="office-link client-row-name" to={'/clients/' + client.id}
                  state={{ ...directoryState, clientDirectoryAction: 'name' }} data-client-name={client.id}
                  onClick={event => rememberOpenedClient(event, client.id, 'name')}>{client.clientName}</Link>
              </td>
              <td role="cell"><span className="office-record-label" aria-hidden>رقم الهاتف</span><ClientPhone phone={client.phoneNumber}/></td>
              <td role="cell"><span className="office-record-label" aria-hidden>القضية المرتبطة</span><LinkedCase client={client} prefix="قضية" directorySearch={directorySearch} onOpen={rememberOpenedClient}/></td>
              <td role="cell" className="office-record-actions">
                <button type="button" className="client-row-preview" aria-pressed={selected?.id === client.id}
                  aria-label={'معاينة ' + client.clientName}
                  onClick={() => updateParams(next => next.set('client', client.id), true)}><Eye size={17} aria-hidden/>معاينة</button>
                <Link className="client-record-link" to={'/clients/' + client.id} state={directoryState}
                data-client-open={client.id} onClick={event => rememberOpenedClient(event, client.id)}
                aria-label={'فتح ملف ' + client.clientName}>فتح الملف <span className="office-table-arrow" aria-hidden>←</span></Link></td>
            </tr>
          ))}</tbody>
        </table>
        {!filteredClients.length && <p>لا توجد نتائج. {searchQuery && <button type="button" className="office-link" onClick={() => changeSearch('')}>مسح البحث</button>}</p>}
      </div>
    )}
    {totalPages>1 && queryIsCurrent && loading === 'succeeded' && <Pagination page={activePage} total={totalPages} onChange={changePage}/>}</div>
    {(loading === 'idle' || loading === 'pending') && (
      <div className="office-context" aria-hidden="true">
        <span className="context-icon"><ContactRound size={25} strokeWidth={1.65}/></span>
        <OfficePlaceholder variant="text" />
      </div>
    )}
    {selected && loading === 'succeeded' && <OfficeContext icon={ContactRound} title="بيانات التواصل" rows={[['الاسم',selected.clientName],['الهاتف',<ClientPhone phone={selected.phoneNumber}/>],['القضية المرتبطة',<LinkedCase client={selected} prefix="ملف" directorySearch={directorySearch} onOpen={rememberOpenedClient}/>]]}/>}
   </div>
   {isOpen && <AddNewClientForm onClose={onClose} onCreated={handleClientCreated}/>}
 </section>;
};
export default Clients;
