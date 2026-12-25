import { LoadingState } from '@mohamy/shared-ui';
import { Container } from'@mohamy/shared-ui';
import { useEffect } from"react";
import { useParams, useNavigate } from"react-router-dom";
import { useAppDispatch, useAppSelector } from"../../redux/hooks";
import HeadTitle from"../../components/public/headTitle/HeadTitle";
import SubTitle from"../../components/public/subTitle/SubTitle";
import { Button } from"@heroui/react";
import fetchSubscriptionDetail from"../../redux/subscriptions/thunk/fetchSubscriptionDetail";

const SubscriptionDetails = () => {
 const { id } = useParams();
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const { selectedDetail: detail, isLoadingDetail, detailError: error } = useAppSelector(
 (state) => state.subscriptions
 );

 useEffect(() => {
 if (id) {
 dispatch(fetchSubscriptionDetail(id));
 }
 }, [dispatch, id]);

 if (isLoadingDetail || (!error && detail?.lawyerSubscriptionId !== id)) {
 return (
 <section>
 <Container>
 <HeadTitle title="إدارة الاشتراكات" />
 <SubTitle title="تفاصيل الاشتراك" />
 <LoadingState />
 </Container>
 </section>
 );
 }

 if (error || !detail) {
 return (
 <section>
 <Container>
 <HeadTitle title="إدارة الاشتراكات" />
 <SubTitle title="تفاصيل الاشتراك" />
 <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4">
 <p className="text-lg app-text-subtle">
 {error ||"الاشتراك غير موجود"}
 </p>
 <Button
 color="primary"
 variant="flat"
 onPress={() => navigate("/subscriptions/subscription-reports")}
 >
 العودة لتقارير الاشتراكات
 </Button>
 </div>
 </Container>
 </section>
 );
 }

 return (
 <section>
 <Container>
 <HeadTitle title="إدارة الاشتراكات" />
 <SubTitle title="تفاصيل الاشتراك" />
 <dl className="office-panel grid gap-5 mb-5 md:grid-cols-2">
 {[
   ['المحامي', detail.lawyerName],
   ['الباقة', detail.planName],
   ['نوع الاشتراك', detail.isTrial ? 'تجريبي' : 'مدفوع'],
   ['حالة الاشتراك', detail.isActive ? 'نشط' : 'غير نشط'],
   ['تاريخ البداية', new Date(detail.startDate).toLocaleDateString('ar-EG', { timeZone:'Africa/Cairo' })],
   ['تاريخ النهاية', new Date(detail.endDate).toLocaleDateString('ar-EG', { timeZone:'Africa/Cairo' })],
   ['سعر الباقة الأساسي الحالي', detail.price + ' ج.م'],
   ['نقاط الذكاء المتبقية', Math.max(0, detail.limit - detail.usedAiRequests) + ' من ' + detail.limit],
 ].map(([label,value]) => <div key={label}><dt>{label}</dt><dd className="text-xl font-bold">{value || '—'}</dd></div>)}
 </dl>
 <Button className="office-secondary" variant="flat" onPress={() => navigate('/subscriptions/subscription-reports')}>العودة لتقارير الاشتراكات</Button>
 </Container>
 </section>
 );
};

export default SubscriptionDetails;
