import { Pin, Star } from 'lucide-react';
import { useOfficePreferences } from '../../hooks/useOfficePreferences';

export function OfficePin({ group, id, label, number }: {
  group: 'cases' | 'templates'; id: string; label: string; number?: string;
}) {
  const { saved, save } = useOfficePreferences(group);
  const pinned = saved.has(id);
  const Icon = group === 'cases' ? Pin : Star;
  const title = group === 'cases' ? (pinned ? 'إلغاء التثبيت' : 'تثبيت في الرئيسية')
    : pinned ? 'إزالة من المفضلة' : 'إضافة للمفضلة';
  return <button type="button" className="office-pin" aria-pressed={pinned}
    title={title} aria-label={title + ' · ' + label}
    onClick={() => save(id, pinned ? undefined : number || id)}>
    <Icon size={18} fill={pinned ? 'currentColor' : 'none'} aria-hidden/>
  </button>;
}
