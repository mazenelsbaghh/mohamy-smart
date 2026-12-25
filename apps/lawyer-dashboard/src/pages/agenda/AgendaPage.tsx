import { OfficeButton, OfficeHeader, OfficeHomeTrail, OfficeTabs } from '../../components/office/OfficeUI';
import { useDirectorySearchParams } from '../../hooks/useDirectorySearchParams';
import { CalendarPlus } from 'lucide-react';
import usePageTitle from '../../hooks/usePageTitle';
import { Container, LoadingState } from'@mohamy/shared-ui';
import './Agenda.css';
import './AgendaForm.css';
import { Calendar, dateFnsLocalizer, Views, type Components, type DateRange, type Formats, type SlotInfo, type View } from "react-big-calendar";
import { addDays, addHours, format, parse, startOfDay, startOfWeek, getDay, isSameDay } from "date-fns";
import { arEG } from "date-fns/locale";
import { officeClock, agendaDayFromUrl, agendaDayLabel, agendaDayNumber, agendaTimeLabel, agendaWeekStartsOn } from './agendaDates';
import { captureAgendaDraft, sessionDraftForCase, type AgendaDrafts, type AgendaFormHandle } from './agendaFormValues';
import "./components/shadcn-big-calendar.css";

import { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button, useDisclosure } from "@heroui/react";
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import FormModal from "../../components/ui/form/FormModal";
import ConfirmDialog from "../../components/common/ConfirmDialog";



import AgendaItemDetailModal from"./components/AgendaItemDetailModal";
import AgendaWeek from './components/AgendaWeek';
import { AppointmentContent, AppointmentListButton, AppointmentTrigger, type AgendaCalendarEvent } from './components/AgendaCalendarAppointment';
import SessionAgendaForm from"./components/SessionAgendaForm";
import ActionAgendaForm from"./components/ActionAgendaForm";
import { AgendaRollTable } from"./components/AgendaRollTable";
import { useAppDispatch, useAppSelector } from"../../hooks/reduxHooks";
import thunkGetAgendaByLawyerId from"../../redux/agenda/thunk/thunkGetAgendaByLawyerId";
import thunkDeleteAgendaItem from"../../redux/agenda/thunk/thunkDeleteAgendaItem";

import type { AgendaItem } from "../../types/agenda";
import { sileo } from "sileo";


const locales = {
  "ar-EG": { ...arEG, options: { ...arEG.options, weekStartsOn: agendaWeekStartsOn } },
};

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek,
  getDay,
  locales,
});

const calendarMessages = {
  allDay: "طوال اليوم",
  previous: "السابق",
  next: "التالي",
  today: "اليوم",
  month: "شهر",
  week: "أسبوع",
  day: "يوم",
  agenda: "أجندة",
  date: "التاريخ",
  time: "الوقت",
  event: "العنصر",
  noEventsInRange: "لا توجد عناصر في هذا النطاق",
  showMore: (total: number) => `+${total} المزيد`,
};

const agendaMonthLabel = new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric' });
const calendarDayColumnLabel = new Intl.DateTimeFormat('ar-EG', { weekday: 'short', day: 'numeric' });
const calendarDateRangeLabel = new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
const formatCalendarDateRange = ({ start, end }: DateRange) => calendarDateRangeLabel.formatRange(start, end);
const formatCalendarTimeRange = ({ start, end }: DateRange) => `${agendaTimeLabel.format(start)} – ${agendaTimeLabel.format(end)}`;
const calendarFormats: Formats = {
  dateFormat: agendaDayNumber.format,
  monthHeaderFormat: agendaMonthLabel.format,
  dayHeaderFormat: agendaDayLabel.format,
  dayFormat: calendarDayColumnLabel.format,
  timeGutterFormat: agendaTimeLabel.format,
  agendaDateFormat: agendaDayLabel.format,
  agendaTimeFormat: agendaTimeLabel.format,
  selectRangeFormat: formatCalendarTimeRange,
  agendaTimeRangeFormat: formatCalendarTimeRange,
  eventTimeRangeFormat: formatCalendarTimeRange,
  eventTimeRangeStartFormat: ({ start }) => `${agendaTimeLabel.format(start)} – `,
  eventTimeRangeEndFormat: ({ end }) => ` – ${agendaTimeLabel.format(end)}`,
  dayRangeHeaderFormat: formatCalendarDateRange,
  agendaHeaderFormat: formatCalendarDateRange,
};

const agendaViews = ['week', 'calendar', 'roll'] as const;
type AgendaView = typeof agendaViews[number];
const calendarViews: View[] = [Views.MONTH, Views.WEEK, Views.DAY, Views.AGENDA];
const defaultAppointmentTime = '09:00';
const appointmentDateTimeFormat = "yyyy-MM-dd'T'HH:mm";
const agendaCalendarComponents: Components<AgendaCalendarEvent> = {
  event: AppointmentContent,
  eventWrapper: AppointmentTrigger,
  agenda: { event: AppointmentListButton },
};

const AgendaPage = () => {
 const dispatch = useAppDispatch();
  usePageTitle('الأجندة');
 const { items, loading, createLoading } = useAppSelector((state) => state.agenda);

 const { user } = useAppSelector((state) => state.auth);

 const [params, updateParams] = useDirectorySearchParams();
 const { isOpen: isAddOpen, onOpen: onAddOpen, onClose: onAddClose } = useDisclosure();
 const { isOpen: isDetailOpen, onOpen: onDetailOpen, onClose: onDetailClose } = useDisclosure();

 const [formType, setFormType] = useState<"Session" |"Action">("Session");
 const [selectedAppointment, setSelectedAppointment] = useState<{ item: AgendaItem; restoreFocus?: () => void } | null>(null);
 const [editingItem, setEditingItem] = useState<AgendaItem | null>(null);
 const [editFocus, setEditFocus] = useState<{ id: string; restoreFocus?: () => void } | null>(null);
 const [formPresent, setFormPresent] = useState(false);
 const [deleteTarget, setDeleteTarget] = useState<AgendaItem | null>(null);

 const viewMode = agendaViews.find(view => view === params.get('view')) ?? 'week';
 const calendarView = calendarViews.find(view => view === params.get('calendarView')) ?? Views.MONTH;

 const selectedDay = agendaDayFromUrl(params.get('date'));
 const setViewMode = (view: AgendaView) => updateParams(next => {
   if (view === 'week') next.delete('view');
   else next.set('view', view);
 });
 const setAgendaDay = (date: string) => updateParams(next => next.set('date', agendaDayFromUrl(date)));
 const selectCalendarView = (view: View, date?: Date) => updateParams(next => {
   if (view === Views.MONTH) next.delete('calendarView');
   else next.set('calendarView', view);
   if (date) next.set('date', format(date, 'yyyy-MM-dd'));
 });
 const showAgendaMonth = () => updateParams(next => {
   next.set('view', 'calendar');
   next.delete('calendarView');
 });

 const requestedCaseId = params.get('caseId');
 const filterCaseId = requestedCaseId && /^[a-z\d-]+$/i.test(requestedCaseId) ? requestedCaseId : null;
 const [selectedCalendarCase, setSelectedCalendarCase] = useState<OfficeOption | null>(null);
 const filterCase = useMemo(() => {
   if (!filterCaseId) return null;
   if (selectedCalendarCase?.id === filterCaseId) return selectedCalendarCase;
   const appointment = items.find(item => item.caseId === filterCaseId);
   const label = [appointment?.caseTitle, appointment?.caseNumber].filter(Boolean).join(' · ');
   return { id: filterCaseId, label: label || filterCaseId };
 }, [filterCaseId, items, selectedCalendarCase]);
 const changeCalendarCase = useCallback((nextCase: OfficeOption | null) => {
   setSelectedCalendarCase(nextCase);
   updateParams(next => {
     if (nextCase) next.set('caseId', nextCase.id);
     else next.delete('caseId');
   });
 }, [updateParams]);
 const [selectedDate, setSelectedDate] = useState('');
 const [selectedEndDate, setSelectedEndDate] = useState<string>("");
 const [formCase, setFormCase] = useState<OfficeOption | null>(null);
 const selectedCaseIdForForm = formCase?.id;
 const [appointmentDrafts, setAppointmentDrafts] = useState<AgendaDrafts>({});
 const agendaFormRef = useRef<AgendaFormHandle>(null);
 const [rollRefreshKey, setRollRefreshKey] = useState(0);
 const agendaDate = new Date(`${selectedDay}T12:00:00`);

 const agendaRef = useRef<HTMLElement>(null);
 const addAppointmentRef = useRef<HTMLButtonElement>(null);
 const calendarContainerRef = useRef<HTMLDivElement | null>(null);
 const trackFormPresence = useCallback((element: HTMLFieldSetElement | null) => setFormPresent(Boolean(element)), []);

 useEffect(() => {
   if (!editFocus || isAddOpen || formPresent || loading === 'pending') return;

   const frame = requestAnimationFrame(() => {
     setEditFocus(null);
     if (document.activeElement !== document.body) return;

     editFocus.restoreFocus?.();
     if (document.activeElement !== document.body) return;

     const selector = `[data-agenda-event="${CSS.escape(editFocus.id)}"]`;
     const appointment = agendaRef.current?.querySelector<HTMLElement>(selector);
     (appointment ?? addAppointmentRef.current)?.focus({ preventScroll: true });
     appointment?.scrollIntoView({ block: 'nearest' });
   });
   return () => cancelAnimationFrame(frame);
 }, [editFocus, formPresent, isAddOpen, loading]);
 
 useEffect(() => {
 if (user) {
 dispatch(thunkGetAgendaByLawyerId({ lawyerId: user.profileId }));

 }
 }, [dispatch, user]);

 const filteredItems = useMemo(() => {
 if (!filterCaseId) return items;
 return items.filter((item) => item.caseId === filterCaseId);
 }, [items, filterCaseId]);

  // Convert agenda items to React Big Calendar events
  const rbcEvents = useMemo<AgendaCalendarEvent[]>(() => {
    return filteredItems.map((item) => {
      const start = officeClock(new Date(item.date));
      const end = item.endDate ? officeClock(new Date(item.endDate)) : new Date(start.getTime() + 60 * 60 * 1000); // 1 hour duration
      return {
        id: item.id,
        title: item.title,
        start,
        end,
        allDay: false,
        resource: item,
      };
    });
  }, [filteredItems]);



 const handleAddClick = useCallback((start = `${selectedDay}T${defaultAppointmentTime}`, end = '') => {
   setEditFocus(null);
   setEditingItem(null);
   setAppointmentDrafts({});
   setSelectedDate(start);
   setSelectedEndDate(end);
   setFormCase(viewMode === 'calendar' ? filterCase : null);
   onAddOpen();
 }, [filterCase, onAddOpen, selectedDay, viewMode]);

 useEffect(() => {
   if (params.get('add') === '1') handleAddClick();
   if (params.has('add')) updateParams(next => next.delete('add'), true);
 }, [params, updateParams, handleAddClick]);

 const handleSelectCalendarSlot = ({ start, end, slots }: SlotInfo) => {
   // The calendar represents a single date cell as a range to the next day.
   const dateOnly = slots.length === 1 && start.getTime() === startOfDay(start).getTime()
     && end.getTime() === addDays(start, 1).getTime();
   if (dateOnly) {
     handleAddClick(`${format(start, 'yyyy-MM-dd')}T${defaultAppointmentTime}`);
     return;
   }

   const startValue = format(start, appointmentDateTimeFormat);
   const endValue = format(end, appointmentDateTimeFormat);
   handleAddClick(startValue, startValue === endValue
     ? format(addHours(start, 1), appointmentDateTimeFormat)
     : endValue);
 };

 const saveAppointmentDraft = () => {
   if (!selectedCaseIdForForm) return;
   const draft = agendaFormRef.current?.getDraft();
   if (draft) setAppointmentDrafts(current => captureAgendaDraft(current, draft, selectedCaseIdForForm));
 };

 const changeAppointmentType = (index: number) => {
   const nextType = index === 0 ? 'Session' : 'Action';
   if (nextType === formType) return;
   saveAppointmentDraft();
   setFormType(nextType);
 };

 const changeAppointmentCase = (nextCase: OfficeOption | null) => {
   if (nextCase?.id !== selectedCaseIdForForm) saveAppointmentDraft();
   setFormCase(nextCase);
 };

 const refreshData = () => {
 if (user) dispatch(thunkGetAgendaByLawyerId({ lawyerId: user.profileId }));
 setRollRefreshKey((value) => value + 1);
 };

 const handleFormClose = () => {
 setEditingItem(null);
 onAddClose();
 };

 const handleFormSaved = (startDate: string) => {
 const savedDay = format(officeClock(new Date(startDate)), 'yyyy-MM-dd');
 const nextFilter = viewMode === 'calendar' && filterCase && formCase && filterCase.id !== formCase.id ? formCase : null;
 if (nextFilter) setSelectedCalendarCase(nextFilter);
 updateParams(next => {
   if (savedDay !== selectedDay) next.set('date', savedDay);
   if (viewMode === 'roll' && formType === 'Action') next.delete('view');
   if (nextFilter) next.set('caseId', nextFilter.id);
 });
 handleFormClose();
 refreshData();
 };

 const handleEditItem = (item: AgendaItem) => {
 setEditFocus({ id: item.id, restoreFocus: selectedAppointment?.restoreFocus });
 setSelectedAppointment(null);
 setEditingItem(item);
 setFormType(item.type);
 const caseLabel = [item.caseTitle, item.caseNumber].filter(Boolean).join(' · ');
 setFormCase({ id: item.caseId, label: caseLabel || (filterCase?.id === item.caseId ? filterCase.label : 'القضية المرتبطة') });
 setSelectedDate("");
 setSelectedEndDate("");
 onDetailClose();
 onAddOpen();
 };

 const handleDeleteItem = async () => {
 if (!deleteTarget) return;
 try {
 await dispatch(thunkDeleteAgendaItem({ id: deleteTarget.id, caseId: deleteTarget.caseId })).unwrap();
 sileo.success({ title:"تم حذف عنصر الأجندة" });
 setDeleteTarget(null);
 setSelectedAppointment(null);
 onDetailClose();
 refreshData();
 } catch (error) {
 throw new Error(typeof error === 'string' && error.trim() ? error : 'تعذّر حذف عنصر الأجندة. أعد المحاولة.', { cause: error });
 }
 };

 

 const selectAgendaDate = (date: Date) => setAgendaDay(format(date, 'yyyy-MM-dd'));
 const showItemDetails = (item: AgendaItem, restoreFocus?: () => void) => {
 setSelectedAppointment({ item, restoreFocus });
 onDetailOpen();
 };
 return (
 <section ref={agendaRef} className="agenda-page office-reference-frame office-reference-tabs" dir="rtl">
 <Container>
 {/* Header */}
 <OfficeHeader title="الأجندة" trail={<OfficeHomeTrail page="المواعيد بتوقيت القاهرة"/>} action={
 <OfficeButton ref={addAppointmentRef} icon={CalendarPlus} onClick={() => handleAddClick()}>إضافة موعد</OfficeButton>
 }/>
 {viewMode === 'calendar' && (
   <div className="agenda-calendar-filter agenda-form-context office-reference-fields">
     <OfficeRecordPicker resource="Case" label="فلتر القضية" value={filterCase} onChange={changeCalendarCase}/>
   </div>
 )}
 {viewMode === 'week' ? (
   <AgendaWeek day={agendaDate} items={items} loading={loading} onSelectDay={selectAgendaDate}
     onSelectItem={showItemDetails} onShowMonth={showAgendaMonth} onShowRoll={() => setViewMode('roll')}
     onRetry={refreshData} />
 ) : (
   <OfficeTabs labels={['الأسبوع','التقويم','الرول']} active={viewMode === 'calendar' ? 1 : 2}
     onChange={index => setViewMode(agendaViews[index])} />
 )}
 {/* Calendar + Day Panel */}
 {viewMode === "week" ? null : viewMode === "calendar" && loading === "failed" ? (
 <div role="alert" className="flex items-center justify-center gap-3 py-8">تعذّر تحميل المواعيد.
 <Button onPress={refreshData}>إعادة المحاولة</Button></div>
 ) : viewMode === "calendar" && loading === "pending" ? (
 <LoadingState variant="calendar" message="تحميل التقويم" />
 ) : (
 <div className="flex gap-5 items-start">
 <AnimatePresence mode="wait">
 {viewMode ==="calendar" ? (
 <>
 <motion.div
 initial={{ opacity: 0, scale: 0.98 }}
 animate={{ opacity: 1, scale: 1 }}
 exit={{ opacity: 0, scale: 0.98 }}
 transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
 className="calendar-box flex-1 min-w-0"
 ref={calendarContainerRef}
 >
 <div style={{ height: "720px", width: "100%" }}>
 <Calendar<AgendaCalendarEvent> getNow={() => officeClock()}
 localizer={localizer}
 events={rbcEvents}
 startAccessor="start"
 endAccessor="end"
 style={{ height: "100%", width: "100%" }}
 culture="ar-EG"
 messages={calendarMessages}
 formats={calendarFormats}
 dayPropGetter={date => isSameDay(date, agendaDate) ? { className: 'agenda-selected-day' } : {}}
 rtl={true}
 views={calendarViews}
 view={calendarView}
 date={agendaDate}
 onNavigate={selectAgendaDate}
 onView={selectCalendarView}
 onDrillDown={(date, view) => selectCalendarView(view, date)}
 selectable={true}
 onSelectSlot={handleSelectCalendarSlot}
 onSelectEvent={(event, interaction) => {
   const selector = `[data-agenda-event="${CSS.escape(event.id)}"]`;
   const opener = interaction.target instanceof Element
     ? interaction.target.closest<HTMLElement>(selector)
     : null;
   const originalPosition = opener ? Array.from(calendarContainerRef.current?.querySelectorAll(selector) ?? []).indexOf(opener) : 0;
   showItemDetails(event.resource, () => {
     // The calendar may replace event elements when releasing the modal's scroll lock.
     const events = calendarContainerRef.current?.querySelectorAll<HTMLElement>(selector);
     const target = opener?.isConnected ? opener : events?.[originalPosition] ?? events?.[0];
     target?.focus({ preventScroll: true });
   });
 }}
 eventPropGetter={event => ({
   className: event.resource.type === 'Session' ? 'event-variant-primary' : 'event-variant-secondary',
   style: { border: 'none', padding: 0 },
 })}
 components={agendaCalendarComponents}
 />
 </div>
 </motion.div>
 </>
 ) : (
 <motion.div
 initial={{ opacity: 0, y: 15 }}
 animate={{ opacity: 1, y: 0 }}
 exit={{ opacity: 0, y: -15 }}
 transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
 className="w-full"
 >
 <AgendaRollTable selectedDate={selectedDay} setSelectedDate={setAgendaDay} refreshKey={rollRefreshKey} />
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 )}

 {/* Detail Modal */}
 <AgendaItemDetailModal
 item={selectedAppointment?.item ?? null}
 restoreFocus={selectedAppointment?.restoreFocus}
 isOpen={isDetailOpen}
 onClose={onDetailClose}
 onEdit={handleEditItem}
 onDelete={setDeleteTarget}
 isDeleting={createLoading ==="pending"}
 />

 {/* Add Agenda Item Modal */}
 <FormModal
 isOpen={isAddOpen}
 onClose={handleFormClose}
 size="2xl"
 appearance="office"
 title={editingItem ? "تعديل الموعد" : "إضافة موعد"}
 isDismissable={createLoading !== "pending"}
 >
 <fieldset ref={trackFormPresence} className="office-save-facts office-reference-fields agenda-form-context" dir="rtl" disabled={createLoading === "pending"}>
   <OfficeRecordPicker resource="Case" label="القضية المرتبطة بالموعد" readOnly={Boolean(editingItem)} value={formCase} onChange={changeAppointmentCase} />
   {!editingItem && selectedCaseIdForForm && (
     <OfficeTabs labels={['جلسة', 'إجراء']} active={formType === "Session" ? 0 : 1}
       onChange={changeAppointmentType} />
   )}
 </fieldset>

 {selectedCaseIdForForm ? (
 formType ==="Session" ? (
 <SessionAgendaForm
 key={`session-${editingItem?.id ?? selectedCaseIdForForm}-${selectedDate}`}
 ref={agendaFormRef}
 draft={editingItem ? undefined : sessionDraftForCase(appointmentDrafts, selectedCaseIdForForm)}
 caseId={selectedCaseIdForForm}
 previousSessions={items.filter((i) => i.caseId === selectedCaseIdForForm)}
 onCancel={handleFormClose}
 onSaved={handleFormSaved}
 defaultDate={selectedDate}
 defaultEndDate={selectedEndDate}
 initialItem={editingItem}
 />
 ) : (
 <ActionAgendaForm
 key={`action-${editingItem?.id ?? selectedCaseIdForForm}-${selectedDate}-${selectedEndDate}`}
 ref={agendaFormRef}
 draft={editingItem ? undefined : { ...appointmentDrafts.action, ...appointmentDrafts.common }}
 caseId={selectedCaseIdForForm}
 onCancel={handleFormClose}
 onSaved={handleFormSaved}
 defaultDate={selectedDate}
 defaultEndDate={selectedEndDate}
 initialItem={editingItem}
 />
 )
 ) : (
 <p className="office-save-facts agenda-form-hint" dir="rtl">اختر قضية أولاً للمتابعة</p>
 )}
 </FormModal>
 <ConfirmDialog
 isOpen={!!deleteTarget}
 onClose={() => setDeleteTarget(null)}
 onConfirm={handleDeleteItem}
 title="حذف عنصر الأجندة"
 description="سيتم حذف هذا العنصر من التقويم والرول. هل تريد المتابعة؟"
 confirmText="حذف"
 cancelText="إلغاء"
 danger
 isLoading={createLoading ==="pending"}
 />
 </Container>
 </section>
 );
};

export default AgendaPage;
