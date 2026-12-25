import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { ArrowLeft, CalendarDays, ChevronRight, ChevronLeft, ListOrdered } from 'lucide-react';
import { addDays, format, isSameDay, startOfWeek } from 'date-fns';
import { OfficeTextDivider } from '../../../components/office/OfficeUI';
import type { AgendaItem } from '../../../types/agenda';
import type { TLoading } from '../../../types/types';
import { officeClock, agendaDayLabel, agendaDayNumber, agendaTimeLabel, agendaWeekStartsOn } from '../agendaDates';

type Props = {
  day: Date;
  items: AgendaItem[];
  loading: TLoading;
  onSelectDay: (day: Date) => void;
  onSelectItem: (item: AgendaItem) => void;
  onShowMonth: () => void;
  onShowRoll: () => void;
  onRetry: () => void;
};

export default function AgendaWeek({ day, items, loading, onSelectDay, onSelectItem, onShowMonth, onShowRoll, onRetry }: Props) {
  const weekStart = startOfWeek(day, { weekStartsOn: agendaWeekStartsOn });
  const appointments = items.filter(item => isSameDay(officeClock(new Date(item.date)), day))
    .sort((first, second) => Date.parse(first.date) - Date.parse(second.date));

  const dates = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const today = officeClock();
  const nextWeek = addDays(weekStart, 7);
  const weekItems = items.filter(item => item.status === 'Scheduled' &&
    officeClock(new Date(item.date)) >= weekStart && officeClock(new Date(item.date)) < nextWeek);
  const sessionCount = weekItems.filter(item => item.type === 'Session').length;
  const next = appointments.find(item => item.status === 'Scheduled' && Date.parse(item.date) >= Date.now());
  return (
    <section className="agenda-week" aria-label="مواعيد الأسبوع">
      <div className="agenda-week-nav">
        <div>
          <button type="button" aria-label="الأسبوع السابق" onClick={() => onSelectDay(addDays(day,-7))}><ChevronRight size={20}/></button>
          <strong aria-live="polite">{day.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })}</strong>
          <button type="button" aria-label="الأسبوع التالي" onClick={() => onSelectDay(addDays(day,7))}><ChevronLeft size={20}/></button>
          <button type="button" onClick={() => onSelectDay(officeClock())}>اليوم</button>
        </div>
        <div>
          <button type="button" onClick={onShowMonth}><CalendarDays size={18} aria-hidden/>عرض الشهر</button>
          <button type="button" onClick={onShowRoll}><ListOrdered size={18} aria-hidden/>رول الجلسات</button>
        </div>
      </div>
      <div className="office-week" role="group" aria-label="اختيار اليوم">
        {dates.map(date => {
          const count = loading === 'succeeded' ? weekItems.filter(item => isSameDay(officeClock(new Date(item.date)), date)).length : 0;
          const weekday = date.toLocaleDateString('ar-EG', { weekday: 'long' });
          return (
            <button type="button" key={format(date, 'yyyy-MM-dd')} aria-pressed={isSameDay(date, day)}
              aria-current={isSameDay(date, today) ? "date" : undefined} aria-label={agendaDayLabel.format(date) + (count ? '، عدد المواعيد ' + count.toLocaleString('ar-EG') : '')}
              onClick={() => onSelectDay(date)}>
              <span className="agenda-weekday">{weekday}</span>
              <span className="agenda-weekday-compact">{weekday.replace(/^ال/, '')}</span>
              <b>{agendaDayNumber.format(date)}</b>
              <span className="agenda-day-dot" data-busy={count > 0} aria-hidden/>
            </button>
          );
        })}
      </div>
      <section className="office-panel agenda-day">
        <div className="office-panel-head">
          <h2 aria-live="polite">{agendaDayLabel.format(day)}</h2>
          {loading === 'succeeded' && <span className="agenda-week-summary">المجدول هذا الأسبوع · الجلسات {sessionCount.toLocaleString('ar-EG')} · الإجراءات {(weekItems.length - sessionCount).toLocaleString('ar-EG')}</span>}
        </div>
        {loading === 'failed' ? (
          <button type="button" className="office-link agenda-day-message" onClick={onRetry}>تعذّر تحميل المواعيد · إعادة المحاولة</button>
        ) : loading !== 'succeeded' ? (
          <OfficePlaceholder label="جارٍ تحميل المواعيد…" />
        ) : appointments.length === 0 ? (
          <p className="agenda-day-message">لا توجد مواعيد في هذا اليوم.</p>
        ) : appointments.map(item => {
          const caseLabel = [item.caseTitle, item.caseNumber].filter(Boolean).join(' · ');
          const venue = item.type === 'Session' ? item.courtName : item.location;
          return (
            <article className="agenda-day-appointment" key={item.id}>
              <button type="button" className="agenda-appointment-button" aria-label={`تفاصيل الموعد · ${item.title}`}
                data-agenda-event={item.id}
                onClick={() => onSelectItem(item)}>
                <span className="office-event">
                  <time dateTime={item.date}>{agendaTimeLabel.format(officeClock(new Date(item.date)))}</time>
                  <span>
                    <b>{item.title}
                      {next === item && <span className="agenda-item-state">الموعد القادم</span>}
                      {item.status !== 'Scheduled' && <span className="agenda-item-state">{{Completed:'مكتمل', Postponed:'مؤجل', Cancelled:'ملغي'}[item.status]}</span>}
                    </b>
                    {(caseLabel || venue) && <small>
                      {caseLabel}
                      {caseLabel && venue && <OfficeTextDivider />}
                      {venue}
                    </small>}
                  </span>
                </span>
                <span className="office-link">تفاصيل الموعد <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></span>
              </button>
            </article>
          );
        })}
      </section>
    </section>
  );
}
