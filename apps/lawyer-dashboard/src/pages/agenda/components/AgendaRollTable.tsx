import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { addDays, format, isValid } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import { OfficeButton } from '../../../components/office/OfficeUI';
import '../../../components/office/OfficeRecordTable.css';
import { useAppDispatch, useAppSelector } from '../../../hooks/reduxHooks';
import thunkGetAgendaRoll from '../../../redux/agenda/thunk/thunkGetAgendaRoll';
import { officeClock, agendaTimeLabel } from '../agendaDates';

const rollDateLabel = new Intl.DateTimeFormat('ar-EG', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
});

type AgendaRollTableProps = {
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  refreshKey?: number;
};

export function AgendaRollTable({ refreshKey = 0, selectedDate, setSelectedDate }: AgendaRollTableProps) {
  const dispatch = useAppDispatch();
  const { rollItems, rollLoading, rollDate } = useAppSelector(state => state.agenda);
  const day = new Date(`${selectedDate}T12:00:00`);
  const today = format(officeClock(), 'yyyy-MM-dd');
  const status = rollDate === selectedDate ? rollLoading : 'pending';

  useEffect(() => {
    void dispatch(thunkGetAgendaRoll({ date: selectedDate }));
  }, [dispatch, selectedDate, refreshKey]);

  const stepDate = (days: number) => setSelectedDate(format(addDays(day, days), 'yyyy-MM-dd'));

  return (
    <section className="office-panel office-reference-fields agenda-roll">
      <div className="office-panel-head agenda-roll-head">
        <div>
          <h2>رول الجلسات</h2>
          <p className="agenda-roll-meta">
            <time dateTime={selectedDate}>{rollDateLabel.format(day)}</time>
            {status === 'succeeded' && <span> · {rollItems.length.toLocaleString('ar-EG')} جلسة</span>}
          </p>
        </div>
        <div className="agenda-roll-controls">
          <div className="agenda-roll-nav" role="group" aria-label="التنقل بين الأيام">
            <OfficeButton secondary icon={ChevronRight} className="agenda-roll-arrow" aria-label="اليوم السابق" onClick={() => stepDate(-1)}/>
            <OfficeButton secondary icon={ChevronLeft} className="agenda-roll-arrow" aria-label="اليوم التالي" onClick={() => stepDate(1)}/>
            <OfficeButton secondary aria-pressed={selectedDate === today} onClick={() => setSelectedDate(today)}>اليوم</OfficeButton>
          </div>
          <label className="office-field agenda-roll-date">
            تغيير التاريخ
            <input type="date" dir="ltr" value={selectedDate} onChange={event => setSelectedDate(event.currentTarget.value || today)}/>
          </label>
        </div>
      </div>
      {status === 'failed' ? (
        <div className="office-choice-notice">
          <p role="alert">تعذّر تحميل رول اليوم المحدد.</p>
          <OfficeButton secondary onClick={() => dispatch(thunkGetAgendaRoll({ date: selectedDate }))}>إعادة المحاولة</OfficeButton>
        </div>
      ) : status !== 'succeeded' ? (
        <OfficePlaceholder variant="table" label="جارٍ تحميل رول الجلسات…" />
      ) : rollItems.length === 0 ? (
        <p>لا توجد جلسات لهذا اليوم.</p>
      ) : (
        <div className="office-table-scroll office-records">
          <table role="table" className="office-table office-record-table" aria-label="جدول رول الجلسات">
            <thead role="rowgroup"><tr role="row">
              <th role="columnheader" scope="col">رقم القضية والمحكمة</th>
              <th role="columnheader" scope="col">الخصوم</th>
              <th role="columnheader" scope="col">القرار السابق</th>
              <th role="columnheader" scope="col">المحامي المكلف</th>
            </tr></thead>
            <tbody role="rowgroup">{rollItems.map(item => {
              const sessionDate = new Date(item.sessionDate);
              return <tr role="row" key={item.id}>
                <td role="cell" className="office-record-name">
                  <strong>{item.caseNumber}</strong>
                  <small className="agenda-roll-meta">
                    {item.sessionDate && isValid(sessionDate) && <><time dateTime={item.sessionDate}>{agendaTimeLabel.format(officeClock(sessionDate))}</time> · </>}
                    <span>{item.courtName}</span>
                  </small>
                </td>
                <td role="cell" className="agenda-roll-parties-cell">
                  <span className="office-record-label" aria-hidden>الخصوم</span>
                  <span className="agenda-roll-party">{item.plaintiffName}</span>
                  {item.defendantName && <small className="agenda-roll-meta">ضد: {item.defendantName}</small>}
                </td>
                <td role="cell">
                  <span className="office-record-label" aria-hidden>القرار السابق</span>
                  {item.previousDecision?.trim() || <span className="agenda-roll-meta">غير مسجّل</span>}
                </td>
                <td role="cell">
                  <span className="office-record-label" aria-hidden>المحامي المكلف</span>
                  {item.assignedLawyerName}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
