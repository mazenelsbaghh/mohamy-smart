import { Check, Minus, Plus } from 'lucide-react';

type MemoInclusionControlProps = {
  label: string;
  included: boolean;
  readOnly: boolean;
  onToggle: () => void;
};

export default function MemoInclusionControl({ label, included, readOnly, onToggle }: MemoInclusionControlProps) {
  const Icon = included ? Check : readOnly ? Minus : Plus;

  return (
    <label className="office-memo-include">
      <input type="checkbox" checked={included} aria-label={label} disabled={readOnly} onChange={onToggle} />
      <span className="office-memo-include-state" aria-hidden>
        <span className="office-memo-include-icon">
          <Icon size={13} strokeWidth={included ? 2.5 : 2} />
        </span>
        {included ? 'في المذكرة' : readOnly ? 'مستبعد' : 'أضف للمذكرة'}
      </span>
    </label>
  );
}
