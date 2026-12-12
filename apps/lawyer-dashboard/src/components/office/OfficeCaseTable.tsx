import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Folder } from 'lucide-react';
import type { TCase } from '../../redux/cases/casesSlice';
import { isOpenCase } from '../../pages/cases/caseSearch';
import './OfficeRecordTable.css';
import { OfficePin } from './OfficePin';

type Props = {
  cases: TCase[];
  label: string;
  loading?: boolean;
  caseDirectorySearch?: string;
  onOpenCase?: (caseId: string) => void;
  actions?: (item: TCase) => ReactNode;
};

const columns = [
  { label: 'اسم القضية', className: 'office-record-name' },
  { label: 'رقم الملف' },
  { label: 'الموكل' },
  { label: 'المحكمة' },
  { label: 'الحالة' },
  { label: 'الإجراءات', className: 'office-record-actions' },
];

export function OfficeCaseTable({ cases, label, loading, caseDirectorySearch, onOpenCase, actions }: Props) {
  return (
    <>
    {loading && <p role="status" className="sr-only">جارٍ تحميل القضايا…</p>}
    <div className="office-table-scroll office-records" aria-busy={loading || undefined}>
      <table role="table" className="office-table office-case-table office-record-table" aria-label={label}>
        <thead role="rowgroup"><tr role="row">
          {columns.map(column => <th role="columnheader" scope="col" key={column.label}>
            {column.className === 'office-record-actions' ? <span className="sr-only">{column.label}</span> : column.label}
          </th>)}
        </tr></thead>
        {loading ? (
          <tbody className="office-case-table-loading" aria-hidden="true">
            {Array.from({ length: 3 }, (_, index) => (
              <tr key={index}>{columns.map(column => (
                <td key={column.label} className={column.className}>
                  <span className="office-loading-line"/>
                </td>
              ))}</tr>
            ))}
          </tbody>
        ) : <tbody role="rowgroup">{cases.map(item => {
          const archived = item.isActive === false;
          const open = isOpenCase(item.status);
          const caseUrl = '/cases/' + item.id;
          const caseState = { caseItem: item, caseDirectorySearch };
          const recordOpen = onOpenCase ? (event: MouseEvent<HTMLAnchorElement>) => {
            if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              onOpenCase(String(item.id));
            }
          } : undefined;
          return (
            <tr role="row" key={item.id}>
              <td role="cell" className="office-record-name"><Link className="office-case-name" to={caseUrl} state={caseState} onClick={recordOpen}>
                {archived && <Folder size={21} strokeWidth={1.65} aria-hidden/>}{item.title}
              </Link>{!archived && <OfficePin group="cases" id={String(item.id)} number={item.number} label={item.title}/>}</td>
              <td role="cell"><span className="office-record-label" aria-hidden>رقم الملف</span>{item.number}</td>
              <td role="cell"><span className="office-record-label" aria-hidden>الموكل</span>{item.clientName || '—'}</td>
              <td role="cell"><span className="office-record-label" aria-hidden>المحكمة</span>{item.court}</td>
              <td role="cell"><span className="office-record-label" aria-hidden>الحالة</span><span className="office-status" data-status={archived || !open ? 'inactive' : 'active'}>
                {archived ? 'مؤرشفة' : open ? 'متداولة' : 'منتهية'}
              </span></td>
              <td role="cell" className="office-case-open office-record-actions">
                <Link className="office-link" to={caseUrl} state={caseState} onClick={recordOpen}
                  data-case-open={item.id} aria-label={'فتح ' + item.title}>
                  فتح <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/>
                </Link>
                {actions?.(item)}
              </td>
            </tr>
          );
        })}</tbody>}
      </table>
    </div>
    </>
  );
}
