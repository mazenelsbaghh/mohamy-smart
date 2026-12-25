import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useId, useRef, useState } from 'react';
import { OfficeButton, OfficeSearch } from '../office/OfficeUI';
import api from '../../APIs/api';
import { useOfficeRecords } from '../../hooks/useOfficeRecords';
import { describeSimilarCases } from '../../pages/cases/casePickerLabels';
import { clientSearchDirection } from '../../pages/clients/clientSearch';
import './OfficeRecordPicker.css';

export type OfficeOption = { id: string; label: string; phoneNumber?: string; court?: string; caseDetails?: string; nationalId?: string | null; address?: string | null };
type RecordItem = Omit<OfficeOption, 'label' | 'caseDetails'> & {
  title?: string; number?: string; clientName?: string; apponentName?: string; creationDate?: string;
};
type Props = {
  resource: 'Case' | 'Client';
  name?: string;
  value: OfficeOption | null;
  onChange: (value: OfficeOption | null) => void;
  label: string;
  error?: string;
  readOnly?: boolean;
};

export function OfficeRecordPages({ page, pages, onChange }: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="office-record-picker-pages" aria-label="صفحات النتائج">
      <OfficeButton secondary aria-disabled={page <= 1} onClick={() => page > 1 && onChange(page - 1)}>السابق</OfficeButton>
      <bdi>{page.toLocaleString('ar-EG')} / {pages.toLocaleString('ar-EG')}</bdi>
      <OfficeButton secondary aria-disabled={page >= pages} onClick={() => page < pages && onChange(page + 1)}>التالي</OfficeButton>
    </nav>
  );
}

export function OfficeRecordPicker({ resource, name, value, onChange, label, error, readOnly = false }: Props) {
  const fieldId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const errorId = `${fieldId}-error`;
  useEffect(() => {
    if (!value || value.label !== value.id) return;
    const controller = new AbortController();
    api.get<{ data: RecordItem }>('/' + resource + '/' + value.id, { signal: controller.signal }).then(({ data }) => {
      const item = data.data;
      const label = item.clientName && resource === 'Client' ? item.clientName : [item.number, item.title].filter(Boolean).join(' · ');
      if (!controller.signal.aborted && label) {
        onChange({ ...value, label, phoneNumber: item.phoneNumber ?? value.phoneNumber, court: item.court ?? value.court });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [value, resource, onChange]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const { items, loading, pages, retry } = useOfficeRecords<RecordItem>(resource, query, page, 25, !readOnly);
  if (readOnly) return <p className="text-sm"><strong>{label}</strong> · {value?.label === value?.id ? 'القضية المسجّلة على الموعد' : value?.label}</p>;
  const records = items.map(item => ({
    ...item,
    label: resource === 'Case'
      ? [item.number, item.title].filter(Boolean).join(' · ') || item.clientName || item.id
      : item.clientName || item.title || item.id,
  }));
  const caseDescriptions = resource === 'Case'
    ? describeSimilarCases(records.map(item => ({ ...item, caption: item.court?.trim() })))
    : undefined;
  const options: OfficeOption[] = records.map(item => ({
    ...item,
    caseDetails: caseDescriptions?.get(item.id) ?? (item.id === value?.id ? value.caseDetails : undefined),
  }));
  if (value && !options.some(item => item.id === value.id)) options.unshift(value);
  const selectedDetails = options.find(item => item.id === value?.id)?.caseDetails;
  const detailsId = `${fieldId}-details`;
  const descriptionIds = [error && errorId, selectedDetails && detailsId].filter(Boolean).join(' ') || undefined;
  const searchLabel = resource === 'Case' ? 'ابحث برقم القضية أو اسمها' : 'ابحث باسم الموكل أو هاتفه';
  return <div className="office-record-picker office-reference-fields">
    <label className="office-record-picker-label" htmlFor={fieldId}>{label}</label>
    <OfficeSearch label={searchLabel} compactPlaceholder={resource === 'Case' ? 'رقم القضية أو اسمها' : 'اسم الموكل أو الهاتف'}
      value={query} inputDirection={resource === 'Client' ? clientSearchDirection(query) : undefined}
      onEnter={() => { if (items.length) selectRef.current?.focus(); }}
      onChange={term => { setQuery(term); setPage(1); }} />
    <select ref={selectRef} id={fieldId} name={name} aria-invalid={error ? true : undefined} aria-describedby={descriptionIds}
      value={value?.id ?? ''}
      onChange={e => onChange(options.find(item => item.id === e.target.value) ?? null)}>
      <option value="">{resource === 'Case' ? 'اختر القضية' : 'اختر الموكل'}</option>
      {options.map(item => {
        const details = resource === 'Client'
          ? [item.phoneNumber?.trim() || 'بدون رقم هاتف']
          : [item.court?.trim(), item.id !== value?.id && item.caseDetails];
        return <option key={item.id} value={item.id}>{[item.label, ...details].filter(Boolean).join(' · ')}</option>;
      })}
    </select>
    {selectedDetails && <small id={detailsId} className="office-record-picker-status office-record-picker-details">{selectedDetails}</small>}
    {error && <span id={errorId} role="alert">{error}</span>}
    {loading === 'pending' && <OfficePlaceholder variant="line" label="جارٍ البحث…" />}
    {loading === 'failed' && <OfficeButton secondary className="office-record-picker-retry" onClick={retry}>تعذّر تحميل القائمة · إعادة المحاولة</OfficeButton>}
    {loading === 'succeeded' && !items.length && <small role="status" className="office-record-picker-status">لا توجد نتائج مطابقة</small>}
    <OfficeRecordPages page={page} pages={pages} onChange={setPage} />
  </div>;
}
