import { Chip } from '@heroui/react';
import { Coins } from 'lucide-react';
import type { AiPointBalance } from '../../redux/aiJobs/aiPointTypes';
import type { TLoading } from '../../types/types';

type AiPointBalancePillProps = {
  balance?: AiPointBalance | null;
  status: TLoading;
  compact?: boolean;
};

export function AiPointBalancePill({ balance, status, compact = false }: AiPointBalancePillProps) {
  const isInactive = balance?.subscriptionActive === false;
  const isEmpty = Boolean(balance && balance.available <= 0);
  if (!balance && (status === 'idle' || status === 'pending')) {
    return <span role="status" className="inline-block w-16 h-6 rounded-full bg-default-100"><span className="sr-only">تحميل الرصيد</span></span>;
  }
  const label = !balance
    ? 'الرصيد غير متاح'
    : isInactive ? 'غير مشترك' : isEmpty ? 'رصيد غير كافٍ (٠)' : null;

  return (
    <Chip
      color={!balance ? 'default' : isInactive ? 'warning' : isEmpty ? 'danger' : 'success'}
      variant="flat"
      startContent={<Coins className="h-4 w-4" />}
      className="font-tajawal"
      dir="rtl"
    >
      {balance && !label ? (
        <span className="text-xs">
          <span className="hidden sm:inline">المتاح: </span>
          {balance.available}{compact ? null : ` / ${balance.limit}`} نقطة
        </span>
      ) : <span className="text-xs font-semibold">{label}</span>}
    </Chip>
  );
}

