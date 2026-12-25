import { cairoDay } from '../../office/officeQueue';
import { useCallback, useRef } from 'react';
import { OfficeButton } from '../../../components/office/OfficeUI';
import FormModal from '../../../components/ui/form/FormModal';
import { ACTION_TYPES, AGENDA_STATUS_OPTIONS, type AgendaItem } from '../../../types/agenda';
import '../AgendaForm.css';

type Props = {
  item: AgendaItem | null;
  restoreFocus?: () => void;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (item: AgendaItem) => void;
  onDelete?: (item: AgendaItem) => void;
  isDeleting?: boolean;
};

const dateTimeFormat = new Intl.DateTimeFormat('ar-EG', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Cairo',
});
const timeFormat = new Intl.DateTimeFormat('ar-EG', {
  hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Cairo',
});

function formatAppointmentTime(value?: string | null, endValue?: string | null) {
  if (!value) return 'غير محدد';
  const start = new Date(value);
  if (Number.isNaN(start.getTime())) return 'غير محدد';
  const startLabel = dateTimeFormat.format(start);
  if (!endValue) return startLabel;

  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return startLabel;
  const formatter = cairoDay(start) === cairoDay(end) ? timeFormat : dateTimeFormat;
  return startLabel + ' حتى ' + formatter.format(end);
}

export default function AgendaItemDetailModal({ item, restoreFocus, isOpen, onClose, onEdit, onDelete, isDeleting = false }: Props) {
  const pendingFocus = useRef<(() => void) | undefined>(undefined);
  const finishClosing = useCallback((content: HTMLDivElement | null) => {
    const target = pendingFocus.current;
    if (content || !target) return;
    pendingFocus.current = undefined;
    // Restore after the modal has released its focus trap.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) target();
    });
  }, []);
  const closeDetails = () => {
    pendingFocus.current = restoreFocus;
    onClose();
  };

  if (!item) return null;

  const isSession = item.type === 'Session';
  const status = AGENDA_STATUS_OPTIONS.find(option => option.key === item.status)?.label ?? item.status;
  const itemDetails: [string, string | null | undefined][] = isSession ? [
      ['نوع الجلسة', item.sessionType],
      ['المحكمة', item.courtName],
      ['قرار الجلسة السابقة', item.previousDecision],
      ['سبب التأجيل', item.postponementReason],
    ] : [
      ['نوع الإجراء', ACTION_TYPES.find(type => type.key === item.actionType)?.label],
      ['تفاصيل الإجراء', item.executionDetails],
      ['الموقع', item.location],
    ];
  const details = [
    ['التاريخ والوقت', formatAppointmentTime(item.date, item.endDate)],
    ['القضية', [item.caseTitle, item.caseNumber].filter(Boolean).join(' · ')],
    ...itemDetails,
  ];

  return (
    <FormModal isOpen={isOpen} onClose={closeDetails} size="lg" appearance="office" title={item.title}
      subtitle={(isSession ? 'جلسة' : 'إجراء') + ' · ' + status} isDismissable={!isDeleting}>
      <div ref={finishClosing} className="office-save-facts agenda-item-details" dir="rtl">
        <dl>
          {details.filter(([, value]) => value).map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        {item.createdAt && <p className="agenda-item-created">تاريخ التسجيل · {formatAppointmentTime(item.createdAt)}</p>}
        <div className="office-save-actions">
          {onEdit && <OfficeButton disabled={isDeleting} onClick={() => onEdit(item)}>تعديل</OfficeButton>}
          <OfficeButton secondary disabled={isDeleting} onClick={closeDetails}>إغلاق</OfficeButton>
          {onDelete && <OfficeButton secondary className="agenda-delete-button" disabled={isDeleting}
            onClick={() => onDelete(item)}>{isDeleting ? 'جارٍ الحذف…' : 'حذف'}</OfficeButton>}
        </div>
      </div>
    </FormModal>
  );
}
