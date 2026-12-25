type MemoInclusionControlProps = {
  label: string;
  included: boolean;
  readOnly: boolean;
  onToggle: () => void;
};

export default function MemoInclusionControl({ label, included, readOnly, onToggle }: MemoInclusionControlProps) {
  return (
    <label className="office-memo-include" title={included ? 'في المذكرة' : readOnly ? 'مستبعد' : 'أضف للمذكرة'}>
      <input type="checkbox" checked={included} aria-label={label} disabled={readOnly} onChange={onToggle} />
      <span className="office-memo-include-state inclusion-status" aria-hidden>
        <span className="review-switch" data-included={included} />
        {included ? "مُدرج" : "مستبعد"}
      </span>
    </label>
  );
}
