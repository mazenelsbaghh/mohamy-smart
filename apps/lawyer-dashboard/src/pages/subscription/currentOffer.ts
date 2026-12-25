type ActivePlan = { subscriptionId?: number; planName: string; startDate: string; endDate: string };
type Offer = { id: number; name: string; durationDays: number; yearlyDurationDays?: number | null };

export function isCurrentOffer(active: ActivePlan | undefined, plan: Offer, yearly: boolean) {
  if (!active) return false;
  if (!active.subscriptionId) return active.planName === plan.name;
  if (active.subscriptionId !== plan.id) return false;
  // A subscription records its interval, not a payment ID. Block ambiguous matches.
  const instant = (value: string) => Date.parse(/T.*(Z|[+-]\d\d:\d\d)$/i.test(value) ? value : value + 'Z');
  const days = (instant(active.endDate) - instant(active.startDate)) / 86400000;
  const annualDays = plan.yearlyDurationDays ?? 365;
  if (days !== annualDays && days !== plan.durationDays) return true;
  return days === (yearly ? annualDays : plan.durationDays);
}
