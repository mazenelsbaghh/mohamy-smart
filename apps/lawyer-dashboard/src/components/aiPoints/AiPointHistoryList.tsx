import './AiPointHistoryList.css';
import type { AiPointTransaction, AiPointTransactionType } from '../../redux/aiJobs/aiPointTypes';

const transactionLabels: Record<AiPointTransactionType, string> = {
  Hold: 'حجز نقاط',
  Charge: 'خصم نقاط',
  Restore: 'إرجاع نقاط',
  NoCharge: 'بدون خصم',
};

const numberFormat = new Intl.NumberFormat('ar-EG');
const dateFormat = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });

type AiPointHistoryListProps = {
  items: AiPointTransaction[];
};

export function AiPointHistoryList({ items }: AiPointHistoryListProps) {
  if (items.length === 0) return null;

  return (
    <ul className="ai-point-history" dir="rtl" role="list" aria-label="عمليات النقاط">
      {items.map(item => {
        const createdAt = Date.parse(item.createdAt);
        return (
          <li key={item.id}>
            <div className="ai-point-history-heading">
              <strong>{item.messageAr}</strong>
              {Number.isFinite(createdAt)
                ? <time dateTime={item.createdAt}>{dateFormat.format(createdAt)}</time>
                : <span>التاريخ غير متاح</span>}
            </div>
            <dl className="ai-point-history-values">
              <div>
                <dt>{transactionLabels[item.transactionType]}</dt>
                <dd>{numberFormat.format(item.points)} نقطة</dd>
              </div>
              <div>
                <dt>المستخدم والمحجوز وقت العملية</dt>
                <dd>{numberFormat.format(item.balanceAfter)}</dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
