import { useEffect } from 'react';
import { useAppDispatch } from '../../../hooks/reduxHooks';
import type { TUser } from '../../../types/types';
import thunkGetLawyerPlan from '../../../redux/subscription/thunk/thunkGetLawyerPlan';
import SubscriptionOverview from '../../subscription/SubscriptionOverview';
import PaymentReturn from '../../subscription/PaymentReturn';
import '../../subscription/Subscription.css';

export default function Subscription({ user }: { user: TUser }) {
  const dispatch = useAppDispatch();
  useEffect(() => {
    if (user.profileId) dispatch(thunkGetLawyerPlan({ lawyerId: user.profileId }));
  }, [dispatch, user.profileId]);
  return <>
    <PaymentReturn />
    <SubscriptionOverview plansUrl="/subscription?view=plans" />
  </>;
}
