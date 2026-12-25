import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import './OfficeContracts.css';
import { OfficePin } from '../../components/office/OfficePin';
import { OfficeHeader, OfficeButton, OfficeSearch, OfficeTabs, OfficeContext } from '../../components/office/OfficeUI';
import { ArrowLeft, FileSignature, Star, Files } from 'lucide-react';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useDirectoryRowFocus } from '../../hooks/useDirectoryRowFocus';
import { useDirectorySearchParams } from '../../hooks/useDirectorySearchParams';
import usePageTitle from '../../hooks/usePageTitle';
import React, { useEffect, useRef, useState } from'react';
import { Link, useLocation, useNavigate, useNavigationType } from'react-router-dom';
import { useDispatch, useSelector } from'react-redux';
import type { AppDispatch, RootState } from'../../redux/store';
import { fetchLegalContracts } from'../../redux/legalContracts/legalContractsSlice';
import { Pagination, Chip } from'@heroui/react';
import { motion } from'framer-motion';


import type { TLegalContract } from'../../types/types';

import { useContractTemplates, lastOpenedContractKey } from './officeContractTemplates';
import api from '../../APIs/api';
import type { TLegalContractDetails } from '@mohamy/shared-types';
import NotFoundImage from'../../components/notFound/NotFoundImage';

const contractTabs = [
 { key: '', label: 'كل العقود', status: '' },
 { key: 'drafts', label: 'مسودات', status: 'DraftingRequested' },
 { key: 'ready', label: 'جاهزة', status: 'Generated' },
] as const;
const rowsPerPage = 10;
const contractDate = new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
let lastOpenedContractRow: { userId: string; locationKey: string; contractId: string } | undefined;

function formatContractDate(value: string) {
 const date = new Date(value);
 return value && Number.isFinite(date.getTime()) ? contractDate.format(date) : 'التاريخ غير متاح';
}

const LegalContractsList: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
  usePageTitle('العقود القانونية');
 const navigate = useNavigate();
 const { key: locationKey, search, state } = useLocation();
 const navigationType = useNavigationType();
 const userId = useSelector((state: RootState) => state.auth.user?.userId);
 const returnContractId = typeof state?.returnContractId === 'string' ? state.returnContractId
   : navigationType === 'POP' && lastOpenedContractRow?.locationKey === locationKey && lastOpenedContractRow.userId === userId
     ? lastOpenedContractRow.contractId : undefined;
 const directoryRef = useRef<HTMLDivElement>(null);
 const [readyForReturn, setReadyForReturn] = useState<string>();
 const directoryState = { contractDirectorySearch: search };
 const [params, updateParams] = useDirectorySearchParams();
 const requestedPage = Number(params.get('page'));
 const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
 const searchQuery = params.get('q') ?? '';
 const query = useDebouncedSearch(searchQuery);
 const activeTab = Math.max(0, contractTabs.findIndex(tab => tab.key === params.get('status')));
 const statusFilter = contractTabs[activeTab].status;
 const queryIsCurrent = query === searchQuery.trim();
 const [listVersion, setListVersion] = useState(0);

 const { contracts, totalContracts, isLoadingContracts, error } = useSelector((state: RootState) => state.legalContracts);

 useEffect(() => {
   if (!queryIsCurrent) return;
   let current = true;
   const request = dispatch(fetchLegalContracts({ page, pageSize: rowsPerPage, searchQuery: query, status: statusFilter }));
   void request.then(action => {
     if (!current || !fetchLegalContracts.fulfilled.match(action)) return;
     const lastPage = Math.max(1, Math.ceil(action.payload.totalRecords / rowsPerPage) || 1);
     if (page <= lastPage) {
       if (returnContractId) setReadyForReturn(locationKey);
       return;
     }
     updateParams(next => {
       if (Number(next.get('page')) !== page || (next.get('q') ?? '').trim() !== query) return;
       if (lastPage === 1) next.delete('page');
       else next.set('page', String(lastPage));
     }, true, returnContractId ? { returnContractId } : undefined);
   });
   return () => { current = false; request.abort(); };
 }, [dispatch, page, query, queryIsCurrent, statusFilter, listVersion, updateParams, locationKey, returnContractId]);

 useDirectoryRowFocus(directoryRef, locationKey,
   returnContractId && readyForReturn === locationKey && !isLoadingContracts && !error
     ? `button[data-contract-open="${CSS.escape(returnContractId)}"]` : undefined);

 const pages = Math.ceil(totalContracts / rowsPerPage) || 1;
 const changePage = (nextPage: number) => updateParams(next => {
   if (nextPage === 1) next.delete('page');
   else next.set('page', String(nextPage));
 });
 const changeSearch = (value: string) => updateParams(next => {
   if (value) next.set('q', value);
   else next.delete('q');
   next.delete('page');
 }, true);
 const changeTab = (index: number) => updateParams(next => {
   const { key } = contractTabs[index];
   if (key) next.set('status', key);
   else next.delete('status');
   next.delete('page');
 });

 const STUCK_THRESHOLD_MS = 10 * 60 * 1000; // 10 minutes

 const isStuckDrafting = (contract: TLegalContract) => {
 if (contract.status !=='DraftingRequested') return false;
 const age = Date.now() - new Date(contract.createdAt).getTime();
 return age > STUCK_THRESHOLD_MS;
 };

 const renderStatus = (status: string, contract?: TLegalContract) => {
 if (status ==='DraftingRequested' && contract && isStuckDrafting(contract)) {
 return <Chip className="office-contract-status" color="warning" variant="flat">الصياغة تستغرق وقتًا أطول</Chip>;
 }
 switch (status) {
 case'Generated':
 return <Chip color="success" variant="flat">مكتمل</Chip>;
 case'DraftingRequested':
 return <Chip color="warning" variant="flat">جاري الصياغة</Chip>;
 case'Failed':
 return <Chip color="danger" variant="flat">فشل</Chip>;
 default:
 return <Chip className="office-contract-status" variant="flat">{status}</Chip>;
 }
 };

 const safeContracts = Array.isArray(contracts) ? contracts : [];
 const filteredContracts = queryIsCurrent ? safeContracts : safeContracts.filter((c: TLegalContract) => {
 if (statusFilter && c.status !== statusFilter && !(statusFilter === 'DraftingRequested' && c.status === 'Failed')) return false;
 if (searchQuery) {
 const q = searchQuery.toLowerCase();
 return c.contractType?.toLowerCase().includes(q) || c.clientName?.toLowerCase().includes(q);
 }
 return true;
 });

 const [lastOpened, setLastOpened] = useState<{ userId: string; contract: TLegalContractDetails }>();
 const opened = lastOpened?.userId === userId ? lastOpened?.contract : undefined;
 const templateLibrary = useContractTemplates();
 const { favorites } = templateLibrary;
 const [favoritesOnly, setFavoritesOnly] = useState(false);
 const visibleTemplates = templateLibrary.templates.filter(template => !favoritesOnly || favorites.has(template.id));
 useEffect(() => {
   if (!userId) return;
   let id: string | null;
   try { id = localStorage.getItem(lastOpenedContractKey(userId)); } catch { return; }
   if (!id) return;
   const request = new AbortController();
   api.get<{ data: TLegalContractDetails }>('/LegalContracts/' + id, { signal: request.signal })
     .then(({data}) => setLastOpened({ userId, contract: data.data })).catch(() => {});
   return () => request.abort();
 }, [userId]);
 return (
 <motion.div 
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 className="office-page office-reference-frame office-contract-list office-reference-tabs"
 >
 <OfficeHeader title="عقود المكتب" trail="العقود" action={<OfficeButton icon={ArrowLeft} onClick={()=>navigate('/legal-contracts/new', { state: directoryState })}>صياغة عقد</OfficeButton>}/>
 <div className="office-split office-contract-split">
 <div className="office-panel office-directory" ref={directoryRef} tabIndex={-1} role="region" aria-label="بحث العقود ونتائجه">
 <OfficeSearch value={searchQuery} onChange={changeSearch} label="ابحث باسم العقد أو الموكل" compactPlaceholder="اسم العقد أو الموكل"/>
 <OfficeTabs labels={contractTabs.map(tab => tab.label)} active={activeTab} onChange={changeTab}/>
 {queryIsCurrent && !isLoadingContracts && !error && <p role="status" className="office-count">عدد النتائج {totalContracts.toLocaleString('ar-EG')}</p>}
 {error && queryIsCurrent && (
   <div className="office-contract-list-error">
     <p role="alert">{error}</p>
     <OfficeButton secondary onClick={() => setListVersion(version => version + 1)}>إعادة تحميل العقود</OfficeButton>
   </div>
 )}

 {isLoadingContracts && <p role="status" className="sr-only">جارٍ تحميل العقود…</p>}
 <div aria-label="قائمة العقود القانونية" aria-busy={isLoadingContracts}>
 {isLoadingContracts ? Array.from({ length: 3 }, (_, index) => (
   <div className="office-list-line office-contract-row office-contract-row-loading" key={index} aria-hidden="true">
     <div>
       <span className="office-loading-line"/>
       <span className="office-loading-line"/>
     </div>
     <span className="office-loading-line"/>
   </div>
 )) : filteredContracts.map(item => {
   const repeatedTitle = filteredContracts.some(contract =>
     contract.contractId !== item.contractId && contract.contractType === item.contractType);
   const caption = ((query || repeatedTitle) && item.clientName) || item.categoryLabel || item.clientName;
   const clientDescription = caption !== item.clientName ? item.clientName : undefined;
   return (
   <div className="office-list-line office-contract-row" key={item.contractId}>
     <div className="contract-title">
       <FileSignature size={24} aria-hidden/>
       <Link className="office-link" to={'/legal-contracts/' + item.contractId} state={{ ...directoryState, contractDirectoryRowId: item.contractId }}
         onClick={() => { if (userId) lastOpenedContractRow = { userId, locationKey, contractId: item.contractId }; }}>{item.contractType}</Link>
       <small>{caption && <bdi className="office-contract-caption">{caption}</bdi>}
         <span className="office-contract-date">
           {caption && <span className="office-reference-divider" aria-hidden>{'　 /　'}</span>}
           {formatContractDate(item.createdAt)}
         </span>
       </small>
       {item.status !== 'Generated' && renderStatus(item.status, item)}
     </div>
     <OfficeButton secondary disabled={!item.contractId} data-contract-open={item.contractId}
       title={clientDescription} aria-description={clientDescription}
       onClick={() => {
         if (userId) lastOpenedContractRow = { userId, locationKey, contractId: item.contractId };
         navigate(`/legal-contracts/${item.contractId}`, {
           state: { ...directoryState, contractDirectoryRowId: item.contractId },
         });
       }}>فتح العقد</OfficeButton>
   </div>
   );
 })}
 {!isLoadingContracts && queryIsCurrent && !error && !filteredContracts.length && <div className="flex flex-col items-center py-8">
   <NotFoundImage text={searchQuery || statusFilter ? "لا توجد عقود مطابقة." : "لا توجد عقود مسجلة بعد."} variant="cases"/>
   {(searchQuery || statusFilter) && <OfficeButton secondary onClick={() => updateParams(next => {
     next.delete('q');
     next.delete('status');
     next.delete('page');
   })}>مسح البحث والفلاتر</OfficeButton>}
 </div>}
 {!isLoadingContracts && queryIsCurrent && !error && pages > 1 &&
   <Pagination aria-label="صفحات العقود" className="mt-4" showControls page={page} total={pages} onChange={changePage}/>}
 </div>
 </div>
 <section className="contract-resources" aria-label="أدوات العقود">
 <section className="office-contract-templates">
   <h2><Files size={22} aria-hidden/>صيغ المكتب</h2>
   {templateLibrary.templates.length > 0 && <>
     <button type="button" className="template-filter" aria-pressed={favoritesOnly}
       onClick={() => setFavoritesOnly(value => !value)}>
       <Star size={17} aria-hidden fill={favoritesOnly ? 'currentColor' : 'none'}/>المفضلة فقط
     </button>
     {favoritesOnly && !visibleTemplates.length && <p role="status">اضغط على النجمة بجانب الصيغة لحفظها هنا.</p>}
   </>}
   {!templateLibrary.loading && !templateLibrary.failed && !templateLibrary.templates.length && <p>لا توجد صيغ محفوظة بعد.</p>}
   {templateLibrary.loading && <OfficePlaceholder label="جارٍ تحميل الصيغ…" />}
   {templateLibrary.failed && <button className="office-link" onClick={templateLibrary.retry}>تعذّر تحميل الصيغ. إعادة المحاولة</button>}
   {visibleTemplates.map(template => (
     <div className="office-list-line" key={template.id}>
       <div><span className="office-template-title"><b>{template.title}</b><OfficePin group="templates" id={template.id} label={template.title}/></span>
       <small>{favorites.has(template.id) ? 'من صيغك المفضلة' : 'صيغة محفوظة للمكتب'}</small></div>
       <OfficeButton secondary onClick={() => navigate('/legal-contracts/new?template=' + encodeURIComponent(template.id), { state: directoryState })}>
         استخدام الصيغة
       </OfficeButton>
     </div>
   ))}
 </section>
 {opened && <OfficeContext title="آخر عقد فتحته" icon={FileSignature}
   rows={[
     ['العقد', <Link className="hover:underline" to={'/legal-contracts/' + opened.contractId} state={directoryState}>{opened.contractTypeName}</Link>],
     ['تاريخ التحرير', formatContractDate(opened.createdAtUtc)],
   ]}/>}
 </section></div></motion.div>
 );
};

export default LegalContractsList;
