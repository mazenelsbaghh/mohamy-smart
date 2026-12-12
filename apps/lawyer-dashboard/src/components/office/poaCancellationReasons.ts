export const poaCancellationReasons = [
  { key: 'death', label: 'وفاة الموكل' },
  { key: 'revoked', label: 'إلغاء من الموكل' },
  { key: 'expired', label: 'انتهاء المدة' },
  { key: 'other', label: 'سبب آخر' },
] as const;

export function poaCancellationReasonLabel(reason: string) {
  return poaCancellationReasons.find(option => option.key === reason)?.label ?? reason;
}
