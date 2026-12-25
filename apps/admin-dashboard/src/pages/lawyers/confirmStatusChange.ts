export function confirmStatusChange(name: string, active: boolean) {
  const action = active ? 'إيقاف' : 'تنشيط';
  const effect = active
    ? 'لن يتمكن من تسجيل الدخول بعد الإيقاف.'
    : 'سيُرفع الإيقاف، وقد يبدأ اشتراك تجريبي إذا كان الحساب مؤهلًا.';
  return window.confirm('تأكيد ' + action + ' حساب ' + name + '؟\n' + effect);
}
