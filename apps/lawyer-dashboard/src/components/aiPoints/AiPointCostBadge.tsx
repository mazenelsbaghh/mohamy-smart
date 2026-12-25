import { Chip } from '@heroui/react';
import { Coins } from 'lucide-react';
import type { AiChargeMetadata } from '../../redux/aiJobs/aiPointTypes';

type AiPointCostBadgeProps = {
  charge?: AiChargeMetadata | null;
  pointCost?: number | null;
};

export function AiPointCostBadge({ charge, pointCost }: AiPointCostBadgeProps) {
  const cost = charge?.pointCost ?? pointCost ?? null;
  if (cost === null) return null;
  if (charge && (charge.chargeState === 'Restored' || charge.chargeState === 'NoCharge' || cost === 0)) {
    return <span className="office-run-cost">{charge.chargeState === 'Restored' ? 'تم رد النقاط المحجوزة' : 'بدون خصم إضافي'}</span>;
  }
  if (cost <= 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 font-tajawal" dir="rtl">
      <Chip
        size="sm"
        variant="flat"
        color="warning"
        startContent={<Coins className="h-4 w-4" />}
        className="font-tajawal"
      >
        {charge?.chargeState === 'Charged' ? 'تم خصم ' : charge?.chargeState === 'Held' ? 'تم حجز ' : 'تكلفة الطلب '}{cost === 1 ? 'نقطة واحدة' : `${cost} نقاط`}
      </Chip>
      <span className="text-xs text-[var(--text-muted)]">
        {charge?.chargeState !== 'Charged' && 'يتم الخصم عند نجاح الطلب فقط.'}
      </span>
    </div>
  );
}
