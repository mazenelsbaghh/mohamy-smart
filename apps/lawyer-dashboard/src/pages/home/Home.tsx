import { OfficeShortcuts } from './OfficeShortcuts';
import OfficeFinder from '../../components/office/OfficeFinder';
import { OfficeHeader } from '../../components/office/OfficeUI';
import { ArrowLeft, History, CalendarDays } from 'lucide-react';
import { OfficeCaseTable } from '../../components/office/OfficeCaseTable';
import { readRecentWorkflow, resumePath } from '../../hooks/recentWorkflow';
import { getWorkflowCatalogItem } from '../cases/subPagesCases/analysis/workflowCatalog';
import usePageTitle from '../../hooks/usePageTitle';
import { CustomCard, Container, CustomButton } from '@mohamy/shared-ui';
import './Home.css';


import StatsCards from '../../components/statsCards/StatsCards';

import CustomList from '../../components/ui/lists/CustomList';

import { IoArrowBack } from "react-icons/io5";
import { GoLaw } from 'react-icons/go';
import { FiCheckCircle } from 'react-icons/fi';
import { FaUsers } from 'react-icons/fa';
import { LuCircleCheck, LuCircleX } from 'react-icons/lu';

import type { AgendaItem } from '../../types/agenda';
import AgendaItemDetailModal from '../agenda/components/AgendaItemDetailModal';
import { Calendar } from '@heroui/react';
import { today, getLocalTimeZone } from "@internationalized/date";
import { Link } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import { useEffect, useState } from 'react';
import { useOfficeRecords } from '../../hooks/useOfficeRecords';
import type { TCase } from '../../redux/cases/casesSlice';
import type { TClient } from '../../types/types';
import { Skeleton } from 'boneyard-js/react';
import NotFoundData from '../../components/notFound/NotFoundData';
import thunkGetReports from '../../redux/reports/thunkGetReports';
import thunkGetAgendaByLawyerId from '../../redux/agenda/thunk/thunkGetAgendaByLawyerId';
import { FiRefreshCw } from 'react-icons/fi';
import PaymentReturn from '../subscription/PaymentReturn';

const Home = () => {


    const dispatch = useAppDispatch();
  usePageTitle('الرئيسية');
    const { user } = useAppSelector((state) => state.auth);
    const userId = user?.userId;
    const [officeToolsOpened, setOfficeToolsOpened] = useState(false);
    const { items: cases, loading: caseLoading, retry: retryCases } = useOfficeRecords<TCase>('Case');
    const { items: clients, loading: clientsLoading, retry: retryClients } = useOfficeRecords<TClient>('Client', '', 1, 10, officeToolsOpened);
    const { reports, loading: reportsLoading } = useAppSelector((state) => state.reports);
    const { items: agendaItems, loading: agendaLoading } = useAppSelector((state) => state.agenda);

    const [appointment, setAppointment] = useState<AgendaItem | null>(null);
    const [selectedDate, setSelectedDate] = useState(today(getLocalTimeZone()));
    
    useEffect(() => {
        if (userId && officeToolsOpened) dispatch(thunkGetReports());
    }, [dispatch, officeToolsOpened, userId]);

    useEffect(() => {
        if (user && agendaLoading === 'idle') {
            dispatch(thunkGetAgendaByLawyerId({ lawyerId: user.profileId }));
        }
    }, [dispatch, user, agendaLoading]);

    const upcoming = agendaItems.filter(item => item.status === 'Scheduled' && Date.parse(item.date) >= Date.now())
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
    const rememberedDraft = readRecentWorkflow(userId);
    const rememberedCase = cases.find(item => String(item.id) === rememberedDraft?.caseId);
    const recent = rememberedCase?.isActive === false ? null : rememberedDraft;
    const recentWorkflow = recent && getWorkflowCatalogItem(recent.route);
    const recentCaseNumber = rememberedCase?.number || recent?.caseNumber;
    const recentCaseName = rememberedCase?.title || recent?.caseName;
    const recentCaseCaption = recent && (recentCaseNumber ? `${recentCaseName}\u3000·\u3000` : recentCaseName);
    const activeCases = cases.filter(item => item.isActive !== false);
    const selectedLocalDay = selectedDate.toDate(getLocalTimeZone()).toDateString();
    const dailyAppointments = agendaItems?.filter(item => item.date && new Date(item.date).toDateString() === selectedLocalDay) || [];

    const todayAppointments = agendaItems.filter(item=>new Date(item.date).toDateString()===new Date().toDateString()).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));

    return (
        <section className="home office-reference-frame">
            <Container>
                <div className="office-home-main">
                    <OfficeHeader title="يومك في المكتب" trail={new Date().toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
                        action={<OfficeFinder />}/>
                    <PaymentReturn/>
                    <OfficeShortcuts cases={cases}/>
                    <div className="office-home-grid">
                      <section className="office-folio">
                        <span className="office-folio-label"><History size={17} strokeWidth={1.65} aria-hidden/>{recent ? 'آخر مسودة' : 'مستندات القضية'}</span>
                        <h2>{recentWorkflow?.selectionTitle ?? 'ابدأ من مستند القضية'}</h2>
                        <p>
                          {recentCaseCaption ?? 'ارفع مستندك وراجع الوقائع قبل الصياغة.'}
                          {recent && recentCaseNumber && <span className="office-home-case-number">{`ملف ${recentCaseNumber}`}</span>}
                        </p>
                        <div className="office-folio-actions">
                          <Link className="office-primary" to={recent ? resumePath(recent) : '/documents#choose-files'}>
                            <ArrowLeft size={18} strokeWidth={1.65} aria-hidden/>
                            {recent?.route === 'defense-memo' ? 'استكمل المذكرة' : recent ? 'استكمل المسودة' : 'اختر مستند القضية'}
                          </Link>
                          {recent && <span>آخر خطوة: {recentWorkflow?.stepLabels[recent.step] ?? recent.stepName}</span>}
                        </div>
                      </section>
                      <section className="office-panel office-today" data-upcoming={todayAppointments.some(item => item.id === upcoming?.id)}><div className="office-panel-head"><h2>مواعيد اليوم</h2><CalendarDays size={20} strokeWidth={1.65} aria-hidden/></div>
                        {agendaLoading === 'failed' ? <button className="office-link" onClick={()=>user && dispatch(thunkGetAgendaByLawyerId({lawyerId:user.profileId}))}>تعذّر تحميل المواعيد · إعادة المحاولة</button> :
                        agendaLoading !== 'succeeded' ? <p>جارٍ تحميل المواعيد…</p> :
                        todayAppointments.length ? todayAppointments.sort((a,b) => Number(b.id === upcoming?.id) - Number(a.id === upcoming?.id)).slice(0,3).map(item=><button className="office-event" key={item.id} onClick={()=>setAppointment(item)}><time>{new Date(item.date).toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'})}</time><span><b>{item.id === upcoming?.id && 'القادم · '}{item.title}</b><small>{[item.caseTitle || cases.find(c => String(c.id) === String(item.caseId))?.title,item.type === 'Session' ? item.courtName : undefined].filter(Boolean).join(' · ')}</small></span></button>) :
                        <p className="my-5">لا توجد مواعيد اليوم.</p>}
                        {upcoming && !todayAppointments.length && <button className="office-link" onClick={()=>setAppointment(upcoming)}>أقرب موعد · {upcoming.title}</button>}
                        <div className="office-today-link"><Link className="office-link" to="/agenda">فتح الأجندة <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></Link></div>
                      </section>
                    </div>
                    <section className="office-panel office-recent-cases"><div className="office-panel-head"><h2>آخر القضايا</h2></div>
                    {caseLoading==='succeeded' ? (activeCases.length
                      ? <OfficeCaseTable cases={activeCases.slice(0,5)} label="آخر القضايا"/>
                      : <p>لا توجد قضايا في القائمة.</p>) :
                    caseLoading==='failed' ? <button className="office-link" onClick={retryCases}>تعذّر تحميل القضايا · إعادة المحاولة</button> : <p>جارٍ تحميل القضايا…</p>}</section>
                </div>
                    <details className="mt-5" onToggle={event => {
                        if (event.currentTarget.open) setOfficeToolsOpened(true);
                    }}><summary className="office-link">باقي أدوات المكتب</summary>
                    {officeToolsOpened && <>
                    <Skeleton
                        name="home-stats"
                        className="mb-6"
                        loading={reportsLoading === 'pending' || reportsLoading === 'idle'}
                        fixture={
                            <StatsCards
                                card1={{ icon: <GoLaw />, iconColor: 'var(--main-color)', text: 'إجمالي القضايا', number: 0 }}
                                card2={{ icon: <FiCheckCircle />, iconColor: 'var(--success-color)', text: 'القضايا المفتوحة', number: 0 }}
                                card3={{ icon: <FaUsers />, iconColor: 'var(--title-color)', text: 'الموكلين', number: 0 }}
                                card4={{ icon: <LuCircleX />, iconColor: '#8B5CF6', text: 'القضايا المنتهية', number: 0 }}
                            />
                        }
                    >
                        {reportsLoading === 'failed' ? (
                            <div className="flex flex-col items-center justify-center py-8 gap-3">
                                <p className="text-sm text-[var(--danger-text)]">تعذر تحميل الإحصائيات</p>
                                <CustomButton type="button" text="إعادة المحاولة" size="sm" radius="full" color="primary" startContent={<FiRefreshCw size={14} />} onClick={() => dispatch(thunkGetReports())} />
                            </div>
                        ) : (
                            <StatsCards
                                card1={{
                                    icon: <GoLaw />,
                                    iconColor: 'var(--main-color)',
                                    text: 'إجمالي القضايا',
                                    number: reports?.totalCases || 0,
                                }}
                                card2={{
                                    icon: <FiCheckCircle />,
                                    iconColor: 'var(--success-color)',
                                    text: 'القضايا المفتوحة',
                                    number: reports?.totalActiveCases || 0,
                                }}
                                card3={{
                                    icon: <FaUsers />,
                                    iconColor: 'var(--title-color)',
                                    text: 'الموكلين',
                                    number: reports?.totalClients || 0,
                                }}
                                card4={{
                                    icon: <LuCircleX />,
                                    iconColor: '#8B5CF6',
                                    text: 'القضايا المنتهية',
                                    number: reports?.totalClosedCases ?? '—',
                                }}
                            />
                        )}
                    </Skeleton>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                        <div className="lg:col-span-2 flex flex-col gap-6">
                            {/* Cases */}
                            <CustomCard>
                                <div className="head">
                                    <h3>إدارة القضايا الجارية</h3>
                                    <Link className="icon" to="/cases" aria-label="عرض كل القضايا"><IoArrowBack aria-hidden="true" /></Link>
                                </div>

                                <Skeleton
                                    name="home-cases-list"
                                    loading={caseLoading === 'pending' || caseLoading === 'idle'}
                                    fixture={
                                        <CustomList>
                                            <ul>
                                                {[1, 2, 3].map(i => (
                                                    <li key={i}>
                                                        <div className='text'><p className="title">عنوان قضية تجريبي</p><p className="subtitle"><strong>النوع : </strong>مدني</p></div>
                                                        <span className="flex items-center gap-1 text-sm font-bold"><LuCircleCheck size={14} color="var(--success-color)" />متداولة</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </CustomList>
                                    }
                                >
                                    {caseLoading === 'failed' && (
                                        <div className="flex flex-col items-center justify-center py-6 gap-3">
                                            <p className="text-sm text-[var(--danger-text)]">تعذر تحميل القضايا</p>
                                            <CustomButton type="button" text="إعادة المحاولة" size="sm" radius="full" color="primary" startContent={<FiRefreshCw size={14} />} onClick={retryCases} />
                                        </div>
                                    )}

                                    {caseLoading === 'succeeded' && (
                                        <CustomList>
                                            <ul>
                                                {activeCases.map((item) => (
                                                    <li key={item.id}>
                                                        <div className='text'>
                                                            <p className="title"><Link className="home-record-link" to={`/cases/${item.id}`}>{item.title}</Link></p>
                                                            <p className="subtitle"><strong>النوع : </strong>{item.caseTypeName}</p>
                                                        </div>
                                                        <span className="flex items-center gap-1 text-sm font-bold">{item.status === 0 || item.status === 'Open' ? <><LuCircleCheck size={14} color="var(--success-color)" />متداولة</> : <><LuCircleX size={14} color="var(--danger-text)" />منتهية</>}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </CustomList>
                                    )}
                                    {activeCases.length < 1 && caseLoading === 'succeeded' && (
                                        <NotFoundData text='قائمة القضايا فارغة' />
                                    )}
                                </Skeleton>

                            </CustomCard>
                            {/* Clients */}
                            <CustomCard>
                                <div className="head">
                                    <h3>إدارة الموكلين</h3>
                                    <Link className="icon" to="/clients" aria-label="عرض كل الموكلين"><IoArrowBack aria-hidden="true" /></Link>
                                </div>
                                <Skeleton
                                    name="home-clients-list"
                                    loading={clientsLoading === 'pending' || clientsLoading === 'idle'}
                                    fixture={
                                        <CustomList>
                                            <ul>
                                                {[1, 2, 3].map(i => (
                                                    <li key={i}>
                                                        <div className="text"><p className="title">اسم موكل تجريبي</p></div>
                                                        <span>موكل حالي</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </CustomList>
                                    }
                                >
                                    {clientsLoading === 'failed' && (
                                        <div className="flex flex-col items-center justify-center py-6 gap-3">
                                            <p className="text-sm text-[var(--danger-text)]">تعذر تحميل الموكلين</p>
                                            <CustomButton type="button" text="إعادة المحاولة" size="sm" radius="full" color="primary" startContent={<FiRefreshCw size={14} />} onClick={retryClients} />
                                        </div>
                                    )}
                                    {clients && clientsLoading === 'succeeded' && (
                                        <CustomList>
                                            <ul>
                                                {clients.map((client) => (
                                                    <li key={client.id}>
                                                        <div className="text">
                                                            <p className="title"><Link className="home-record-link" to={`/clients/${client.id}`}>{client.clientName}</Link></p>
                                                        </div>
                                                        <span>موكل حالي</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </CustomList>
                                    )}
                                    {clients.length < 1 && clientsLoading === 'succeeded' && (
                                        <NotFoundData text='قائمة الموكلين فارغة' />
                                    )}
                                </Skeleton>
                            </CustomCard>
                        </div>

                        <div className="lg:col-span-1">

                            <div className="calendar-container">
                                <Calendar
                                    className='calendar-box w-full'
                                    aria-label="اختر يومًا لعرض مواعيده"
                                    value={selectedDate}
                                    onChange={setSelectedDate}
                                />

                                <div className="today-appointments mt-8">
                                    <div className="flex justify-between items-center mb-4">
                                        <h3>{selectedDate.compare(today(getLocalTimeZone())) === 0 ? 'مواعيد اليوم' : `مواعيد ${selectedDate.toDate(getLocalTimeZone()).toLocaleDateString('ar-EG')}`}</h3>
                                        <Link to='/agenda'>عرض الكل</Link>
                                    </div>

                                    <Skeleton
                                        name="home-agenda"
                                        loading={agendaLoading === 'pending' || agendaLoading === 'idle'}
                                        fixture={
                                            <div className="flex flex-col gap-4">
                                                {[1, 2, 3].map(i => (
                                                    <div key={i} className="appointment-card flex justify-between items-center">
                                                        <div className='flex items-center gap-4'>
                                                            <div className="avatar"><FaUsers /></div>
                                                            <div className="text"><p className="title">12:00 PM</p><p>موعد تجريبي</p></div>
                                                        </div>
                                                        <span></span>
                                                    </div>
                                                ))}
                                            </div>
                                        }
                                    >
                                        {agendaLoading === 'failed' && (
                                            <div className="flex flex-col items-center justify-center py-6 gap-3">
                                                <p className="text-sm text-[var(--danger-text)]">تعذر تحميل المواعيد</p>
                                                <CustomButton type="button" text="إعادة المحاولة" size="sm" radius="full" color="primary" startContent={<FiRefreshCw size={14} />} onClick={() => user && dispatch(thunkGetAgendaByLawyerId({ lawyerId: user.profileId }))} />
                                            </div>
                                        )}

                                        {agendaLoading === 'succeeded' && dailyAppointments.length === 0 && (
                                            <NotFoundData text='لا توجد مواعيد في هذا اليوم' />
                                        )}

                                        {agendaLoading === 'succeeded' && dailyAppointments.length > 0 && (
                                            <div className="flex flex-col gap-4">
                                                {dailyAppointments.map((app) => (
                                                    <button type="button" key={app.id} onClick={() => setAppointment(app)} className="appointment-card flex justify-between items-center text-start">
                                                        <span className="appointment-content flex items-center gap-4">
                                                            <span className="avatar">
                                                                <FaUsers />
                                                            </span>
                                                            <span className="text">
                                                                <strong className="block">
                                                                    {new Date(app.date).toLocaleTimeString('ar-EG', {
                                                                        hour: '2-digit',
                                                                        minute: '2-digit',
                                                                        hour12: true
                                                                    })}
                                                                </strong>
                                                                {app.title}
                                                            </span>
                                                        </span>
                                                        <IoArrowBack aria-hidden="true" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </Skeleton>
                                </div>
                            </div>

                        </div>
                    </div>
                    <section className="home-training-video" aria-labelledby="home-training-video-title">
                        <div className="home-training-video__content">
                            <span className="home-training-video__eyebrow">شرح المنصة</span>
                            <h3 id="home-training-video-title">شاهد الجولة الكاملة لمحامي سمارت</h3>
                            <p>الفيديو يشرح التسجيل، القوائم، المحادثة الذكية، الأجندة، رفع المستندات، تحليل القضايا، الموكلين، العقود، والمكتبة القانونية.</p>
                        </div>
                        <div className="home-training-video__player">
                            <iframe
                                src="https://www.youtube.com/embed/RLO_qRNAu0s?rel=0&modestbranding=1"
                                title="شرح منصة محامي سمارت"
                                loading="lazy"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                referrerPolicy="strict-origin-when-cross-origin"
                                allowFullScreen
                            />
                        </div>
                    </section>
                    </>}
                    </details>
            </Container>
            <AgendaItemDetailModal item={appointment} isOpen={Boolean(appointment)} onClose={() => setAppointment(null)} />
        </section>
    );
};

export default Home;
