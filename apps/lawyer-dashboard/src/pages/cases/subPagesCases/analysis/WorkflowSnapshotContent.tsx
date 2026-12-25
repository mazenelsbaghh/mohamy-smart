import { sanitizeHtml } from '@mohamy/shared-utils';

import { isRecord, readableFields } from './workflowSnapshotFields';

export default function WorkflowSnapshotContent({ value, richText = false, heading }: { value: unknown; richText?: boolean; heading?: string }) {
  if (typeof value === 'string') {
    return richText && /<\/?(?:p|div|span|h[1-4]|table|ul|ol|br|strong|b)\b/i.test(value)
      ? <div className="office-snapshot-copy" dangerouslySetInnerHTML={{ __html: sanitizeHtml(value) }} />
      : <p className="office-snapshot-copy" dir="auto">{value}</p>;
  }
  if (typeof value === 'boolean') return <p>{value ? 'نعم' : 'لا'}</p>;
  if (typeof value === 'number') return <p>{value.toLocaleString('ar-EG')}</p>;
  if (Array.isArray(value)) return (
    <ul>{value.map((item, index) => item == null ? null :
      <li key={index}><WorkflowSnapshotContent value={item} /></li>)}</ul>
  );
  if (!isRecord(value)) return null;
  return (
    <dl className="office-snapshot-fields">
      {readableFields(value).map(field => (
        <div key={field.key} data-inline={!!field.label && field.label !== heading && typeof field.value !== 'object'}>
          <dt dir="auto" className={field.label === heading ? 'sr-only' : undefined}>{field.label || <span className="sr-only">النص المحفوظ</span>}</dt>
          <dd><WorkflowSnapshotContent value={field.value} richText={field.isDocument} /></dd>
        </div>
      ))}
    </dl>
  );
}
