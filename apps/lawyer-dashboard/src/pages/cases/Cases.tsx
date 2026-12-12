import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useDirectoryRowFocus } from '../../hooks/useDirectoryRowFocus';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import'./Cases.css';
import { OfficeHeader, OfficeHomeTrail, OfficeButton, OfficeSearch, OfficeTabs } from '../../components/office/OfficeUI';
import { Archive, ArchiveRestore, Inbox, MoreHorizontal, Plus, RotateCcw, X } from 'lucide-react';
import NotFoundImage from'../../components/notFound/NotFoundImage';


import { Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Pagination } from'@heroui/react';

import { useLocation, useNavigate, useNavigationType, useSearchParams } from'react-router-dom';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from'react';
import thunkGetAllCases from'../../redux/cases/thunk/thunkGetAllCases';
import thunkSetCaseArchived from'../../redux/cases/thunk/thunkSetCaseArchived';
import { normalizePaginatedCases } from'../../redux/cases/casesSlice';

import { sileo } from'sileo';
import { caseMatchesSearch, isOpenCase } from './caseSearch';
import { OfficeCaseTable } from '../../components/office/OfficeCaseTable';

const caseTabs = [
 { key: '', label: 'كل القضايا', status: undefined },
 { key: 'open', label: 'متداولة', status: 0 },
 { key: 'closed', label: 'منتهية', status: 1 },
 { key: 'archived', label: 'المؤرشفة', status: undefined },
] as const;

let lastOpenedCase: { userId: string; locationKey: string; caseId: string } | undefined;

const Cases = () => {
 const dispatch = useAppDispatch();
  usePageTitle('القضايا');
 const { cases, totalPages, totalRecords, listLoading, listError } = useAppSelector((state) => state.cases);
 const { user } = useAppSelector((state) => state.auth);
 const navigate = useNavigate();
 const location = useLocation();
 const navigationType = useNavigationType();
 const returnCaseId = typeof location.state?.returnCaseId === 'string' ? location.state.returnCaseId
   : navigationType === 'POP' && lastOpenedCase?.locationKey === location.key && lastOpenedCase.userId === user?.userId
     ? lastOpenedCase.caseId : undefined;
 const directoryRef = useRef<HTMLDivElement>(null);
 const [readyForReturn, setReadyForReturn] = useState<string>();
 const safeCases = useMemo(() => Array.isArray(cases) ? cases : [], [cases]);
 
 const [params, setParams] = useSearchParams();
 const latestParams = useRef(params);
 const searchQuery = params.get('q') ?? '';
 const trimmedSearch = searchQuery.trim();
 const debouncedSearchQuery = useDebouncedSearch(searchQuery);
 const activeTab = Math.max(0, caseTabs.findIndex(tab => tab.key === params.get('status')));
 const { key, status } = caseTabs[activeTab];
 const showArchived = key === 'archived';
 const requestedPage = Number(params.get('page'));
 const pageNumber = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
 const [mutatingCaseId, setMutatingCaseId] = useState<string | number | null>(null);
 const [listVersion, setListVersion] = useState(0);

 useLayoutEffect(() => {
   latestParams.current = params;
 }, [params]);

 const updateParams = useCallback((edit: (next: URLSearchParams) => void, replace = false, state?: unknown) => {
   // Search and filter clicks can arrive before React Router renders the last update.
   const next = new URLSearchParams(latestParams.current);
   edit(next);
   latestParams.current = next;
   setParams(next, { replace, state });
 }, [setParams]);

 const changePage = useCallback((page: number, replace = false) => {
   updateParams(next => {
     if (page === 1) next.delete('page');
     else next.set('page', String(page));
   }, replace, replace && returnCaseId ? { returnCaseId } : undefined);
 }, [returnCaseId, updateParams]);

 useEffect(() => {
   if (!user || trimmedSearch !== debouncedSearchQuery) return;
   let active = true;
   const requestParams = params.toString();
   const request = dispatch(thunkGetAllCases({
     pageNumber,
     lawyerId: user.userId,
     isActive: !showArchived,
     searchQuery: debouncedSearchQuery,
     status,
   }));
   void request.then(action => {
     if (!active || latestParams.current.toString() !== requestParams || !thunkGetAllCases.fulfilled.match(action)) return;
     const lastPage = Math.max(1, normalizePaginatedCases(action.payload).totalPages);
     if (pageNumber > lastPage) changePage(lastPage, true);
     else if (returnCaseId) setReadyForReturn(location.key);
   });
   return () => { active = false; request.abort(); };
 }, [dispatch, user, pageNumber, showArchived, debouncedSearchQuery, trimmedSearch, status, listVersion, changePage, params, returnCaseId, location.key]);

 useDirectoryRowFocus(directoryRef, location.key,
   returnCaseId && listLoading === 'succeeded' && readyForReturn === location.key
     ? `a[data-case-open="${CSS.escape(returnCaseId)}"]` : undefined);

 const filteredCases = useMemo(() => {
 return safeCases.filter((caseItem) => {
 const archiveMatches = (caseItem.isActive === false) === showArchived;
 const statusMatches = status === undefined || isOpenCase(caseItem.status) === (status === 0);
 return archiveMatches && statusMatches && (trimmedSearch === debouncedSearchQuery || caseMatchesSearch(caseItem, searchQuery));
 });
 }, [safeCases, searchQuery, trimmedSearch, debouncedSearchQuery, showArchived, status]);

 const filtering = Boolean(trimmedSearch) || status !== undefined;
 const handleSearchChange = (value: string) => {
   updateParams(next => {
     if (value) next.set('q', value);
     else next.delete('q');
     next.delete('page');
   }, true);
 };

 const handleTabChange = (index: number) => {
   updateParams(next => {
     const tab = caseTabs[index];
     if (tab.key) next.set('status', tab.key);
     else next.delete('status');
     next.delete('page');
   });
 };

 const handleArchiveStatus = async (caseId: string | number, isArchived: boolean) => {
 if (mutatingCaseId !== null) return;
 setMutatingCaseId(caseId);
 try {
 await dispatch(thunkSetCaseArchived({ id: caseId, isArchived })).unwrap();
 sileo.success({ title: isArchived ?'تمت أرشفة القضية' :'تم استرجاع القضية' });
 setListVersion(version => version + 1);
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذر تحديث حالة القضية' });
 } finally {
 setMutatingCaseId(null);
 }
 };

 return (
 <section className="cases office-reference-frame office-reference-tabs">
 <Container>
 <OfficeHeader title="القضايا" trail={<OfficeHomeTrail page="ملفات القضايا"/>} action={<OfficeButton icon={Plus} onClick={()=>navigate('/documents')}>فتح قضية جديدة</OfficeButton>}/>
 <div className="office-panel office-case-directory office-directory" ref={directoryRef} tabIndex={-1}
   role="region" aria-label="بحث القضايا ونتائجه">
 <OfficeSearch value={searchQuery} onChange={handleSearchChange} label="ابحث برقم القضية أو اسم الموكل أو المحكمة" compactPlaceholder="رقم القضية، الموكل، المحكمة"/>
 <OfficeTabs labels={caseTabs.map(tab => tab.label)} active={activeTab} onChange={handleTabChange}/>
 <div className="w-full">
  {listLoading === 'succeeded' && trimmedSearch === debouncedSearchQuery && <p role="status" className="office-count">إجمالي النتائج {totalRecords.toLocaleString('ar-EG')}{totalPages > 1 && <> · صفحة {pageNumber.toLocaleString('ar-EG')} من {totalPages.toLocaleString('ar-EG')}</>}</p>}
 <OfficeCaseTable cases={filteredCases} label="جدول القضايا" caseDirectorySearch={params.size ? '?' + params : ''}
 loading={listLoading === 'pending' || listLoading === 'idle'}
 onOpenCase={caseId => { if (user) lastOpenedCase = { userId: user.userId, locationKey: location.key, caseId }; }}
 actions={caseItem => {
   const label = 'إجراءات ' + caseItem.title;
   const archived = caseItem.isActive === false;
   const ActionIcon = archived ? ArchiveRestore : Archive;
   return (
     <Dropdown placement="bottom-start" shouldBlockScroll={false} classNames={{ content: 'office-action-popover' }}>
       <DropdownTrigger>
         <button type="button" className="office-case-menu-trigger" aria-label={label}>
           <MoreHorizontal size={18} aria-hidden/>
         </button>
       </DropdownTrigger>
       <DropdownMenu aria-label={label} disabledKeys={mutatingCaseId === null ? [] : ['archive-state']}
         onAction={() => void handleArchiveStatus(caseItem.id, !archived)}>
         <DropdownItem key="archive-state" classNames={{ title: 'text-base font-bold' }}
           startContent={<ActionIcon size={17} strokeWidth={1.65} aria-hidden/>}>
           {archived ? 'استرجاع' : 'أرشفة'}
         </DropdownItem>
       </DropdownMenu>
     </Dropdown>
   );
 }}/>
 {
 listLoading === 'succeeded' && debouncedSearchQuery === trimmedSearch && filteredCases.length === 0 ? (
 <div className="flex flex-col items-center justify-center py-10 gap-3">
 <NotFoundImage text={filtering ? `لا توجد قضايا مطابقة${trimmedSearch ? ' لـ«' + trimmedSearch + '»' : ''}${status !== undefined ? ' ضمن القضايا ال' + caseTabs[activeTab].label : ''}.` : showArchived ?'لا توجد قضايا مؤرشفة لعرضها.' :'لا توجد بيانات قضايا لعرضها.'} variant='cases' />
 <OfficeButton icon={status !== undefined || showArchived ? Inbox : filtering ? X : Plus}
   onClick={filtering ? () => { if (status !== undefined) handleTabChange(0); else handleSearchChange(''); } : showArchived ? () => handleTabChange(0) : () => navigate('/documents')}>
   {filtering ? (status !== undefined ? 'عرض كل الحالات' : 'مسح البحث') : showArchived ? 'عرض القضايا النشطة' : 'إنشاء قضية'}
 </OfficeButton>
 </div>
 ) : (
 listLoading === 'failed' ? (
 <div className="flex flex-col items-center gap-3 p-5 text-center">
 <p role="alert">{listError || 'تعذّر تحميل قائمة القضايا.'}</p>
 <OfficeButton secondary icon={RotateCcw} onClick={() => setListVersion(version => version + 1)}>
   إعادة تحميل القضايا
 </OfficeButton>
 </div>
 ) : null
 )
 }
 </div>

 {listLoading === 'succeeded' && totalPages > 1 && (
 <div className="flex w-full justify-center mt-6">
 <Pagination
 aria-label="صفحات القضايا"
 getItemAriaLabel={page => typeof page === 'number' ? `الصفحة ${page.toLocaleString('ar-EG')}` : 'صفحات أخرى'}
 page={pageNumber}
 total={totalPages}
 onChange={changePage}
 color='primary'
 className='cursor-pointer'
 />
 </div>
 )}
 </div>
 </Container>
 </section>
 );
};

export default Cases;
