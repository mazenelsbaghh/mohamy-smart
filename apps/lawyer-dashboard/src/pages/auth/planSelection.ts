export function planSelection(search: string) {
  const params = new URLSearchParams(search);
  const plan = params.get('plan');
  if (!plan || !/^[1-9][0-9]{0,8}$/.test(plan)) return '';
  return new URLSearchParams({ plan, cycle: params.get('cycle') === 'yearly' ? 'yearly' : 'monthly' }).toString();
}
