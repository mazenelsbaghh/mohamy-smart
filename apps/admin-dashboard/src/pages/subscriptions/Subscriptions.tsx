import { CustomButton, CustomCard, Container, CustomTable } from'@mohamy/shared-ui';
import { useEffect, useState } from"react";
import { useAppDispatch, useAppSelector } from"../../redux/hooks";

import HeadTitle from"../../components/public/headTitle/HeadTitle";
import StatsCards from"../../components/public/statsCards/StatsCards";
import { RiExchangeDollarLine } from"react-icons/ri";
import { IoMdCheckmarkCircleOutline } from"react-icons/io";
import { IoCloseCircleOutline } from"react-icons/io5";
import SubTitle from"../../components/public/subTitle/SubTitle";

import SubscriptionsChart from"../../components/charts/SubscriptionsChart";

import { Link } from"react-router-dom";
import { GoArrowLeft } from"react-icons/go";

import fetchSubscriptionsReport from"../../redux/reports/thunk/fetchSubscriptionsReport";
import fetchLawyerSubscriptions from"../../redux/subscriptions/thunk/fetchSubscriptionsReport";
import { ledgerWorkbook } from './exportLedger';
import SkeletonStatsCards from"../../components/skeleton/SkeletonStatsCards";
import SkeletonTable from"../../components/skeleton/SkeletonTable";
import AdminFilterToolbar from"../../components/adminFilters/AdminFilterToolbar";
import { recordMatchesAdminSearch } from"../../components/adminFilters/adminFilterUtils";

const columns = [
 { key:"lawyerName", label:"اسم المستخدم" },
 { key:"planName", label:"الخطة" },
 { key:"endDate", label:"تاريخ الانتهاء" },
 { key:"isActive", label:"الحالة" },
];

const Subscriptions = () => {
 const dispatch = useAppDispatch();
 const { subscriptionsReport, isLoadingSubscriptionsReport, errorSubscriptions } = useAppSelector(
 (state) => state.reports
 );
 const { records, isLoading: subscriptionsLoading, error: recordsError } = useAppSelector(
 (state) => state.subscriptions
 );
 const [searchQuery, setSearchQuery] = useState("");
 const [statusFilter, setStatusFilter] = useState("");

 useEffect(() => {
 dispatch(fetchSubscriptionsReport({}));
 dispatch(fetchLawyerSubscriptions({ isPaid: true, recentOnly:true }));
 }, [dispatch]);

 const recentRecords = records.slice(0, 5);
 const filteredRecentRecords = recentRecords.filter((r) => {
 const matchesStatus = statusFilter ==="active"
 ? r.isActive
 : statusFilter ==="expired"
 ? !r.isActive
 : true;
 const matchesSearch = recordMatchesAdminSearch(searchQuery, [
 r.lawyerName,
 r.planName,
 r.isActive ?"نشطة" :"منتهية",
 r.isTrial ?"تجريبية" :"مدفوعة",
 ]);
 return matchesStatus && matchesSearch;
 });

 const tableData = filteredRecentRecords.map((r) => ({
 key: r.lawyerSubscriptionId,
 lawyerName: <Link className="underline" to={'/subscriptions/subscription-reports/' + r.lawyerSubscriptionId}>{r.lawyerName || 'التفاصيل'}</Link>,
 planName: r.isTrial ? (
    <div className="flex items-center gap-1.5 justify-start">
      <span>{r.planName}</span>
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--main-color)]/10 text-[var(--main-color)] font-medium">تجريبية</span>
    </div>
  ) : r.planName ||"-",
 endDate: r.endDate ? new Date(r.endDate).toLocaleDateString("ar-EG", {timeZone:"Africa/Cairo"}) :"-",
 isActive: r.isActive ?"نشطة" :"منتهية",
 }));
 const isFiltering = Boolean(searchQuery.trim() || statusFilter);

 const [downloading, setDownloading] = useState(false);
 const [downloadError, setDownloadError] = useState(false);
 const handleDownloadReport = async () => {
   if (downloading) return;
   setDownloading(true);
   setDownloadError(false);
   try {
     const workbook = await ledgerWorkbook();
     const { writeFile } = await import('xlsx');
     writeFile(workbook, 'subscriptions-report.xlsx');
   } catch {
     setDownloadError(true);
   } finally {
     setDownloading(false);
   }
 };

 if (errorSubscriptions || recordsError) return <Container>
   <HeadTitle title="إدارة الاشتراكات" />
   <p role="alert">تعذّر تحميل بيانات الاشتراكات. <button onClick={() => {
     dispatch(fetchSubscriptionsReport({}));
     dispatch(fetchLawyerSubscriptions({ isPaid:true, recentOnly:true }));
   }}>إعادة المحاولة</button></p>
 </Container>;

  if (isLoadingSubscriptionsReport || subscriptionsLoading) {
  return (
  <section className="subscriptions">
  <Container>
  <HeadTitle title="إدارة الاشتراكات" />
  <SkeletonStatsCards />
  <div className="w-full mt-8">
  <SkeletonTable rows={5} cols={4} />
  </div>
  </Container>
  </section>
  );
  }

 return (
 <section className="subscriptions">
 <Container>
 <HeadTitle title="إدارة الاشتراكات" />
 <StatsCards
 card1={{
 icon: <RiExchangeDollarLine />,
 iconColor:"#8B5CF6",
 text:"إجمالي الاشتراكات",
 number: subscriptionsReport?.totalSubscriptions ?? "—",
 }}
 card2={{
 icon: <IoMdCheckmarkCircleOutline />,
 iconColor:"#34BF49",
 text:"المدفوعة النشطة",
 number: subscriptionsReport?.activePaid ?? "—",
 }}
 card3={{
 icon: <IoCloseCircleOutline />,
 iconColor:"#06B6D4",
 text:"الاشتراكات التجريبية",
 number: subscriptionsReport?.totalTrial ?? "—",
 }}
 />
 <SubTitle title="الإيرادات الشهرية بالجنيه المصري"
 components={
 <div>
 <CustomButton
 type="button"
 text={downloading ? "جارٍ التصدير…" : "تحميل سجل المدفوعات"}
 radius="full"
 size="md"
 color="default"
 onClick={handleDownloadReport}
 startContent={<img src="/images/icons-excel.png" alt="excel" />}
 />
 </div>
 }
 />
 {downloadError && <p role="alert">تعذّر تصدير السجل كاملًا. أعد المحاولة.</p>}
 <CustomCard>
 <div className="w-full h-[35vh]">
 <SubscriptionsChart />
 </div>
 </CustomCard>
 <div className="w-full mt-12">
 <SubTitle title="آخر خمسة اشتراكات مدفوعة"
 components={
 <Link to="/subscriptions/subscription-reports" className="sub-title-link">
 التفاصيل
 <GoArrowLeft />
 </Link>
 }
 />
 <AdminFilterToolbar
 searchValue={searchQuery}
 onSearchChange={setSearchQuery}
 searchPlaceholder="بحث ضمن آخر خمسة اشتراكات"
 totalCount={recentRecords.length}
 filteredCount={filteredRecentRecords.length}
 isFiltering={isFiltering}
 onReset={() => {
 setSearchQuery("");
 setStatusFilter("");
 }}
 filters={[
 {
 key:"status",
 label:"الحالة",
 value: statusFilter,
 onChange: setStatusFilter,
 options: [
 { value:"", label:"الكل" },
 { value:"active", label:"نشطة" },
 { value:"expired", label:"منتهية" },
 ],
 },
 ]}
 />
 {tableData.length ? (
 <CustomTable data={tableData} columns={columns} />
 ) : (
 <div className="w-full rounded-xl border border-[var(--border-color,#1B1B1B15)] bg-[var(--card-bg,#FBFAE8)] p-6 text-center text-sm text-[var(--text-secondary)]">
 لا توجد نتائج ضمن آخر خمسة اشتراكات
 </div>
 )}
 </div>
 </Container>
 </section>
 );
};

export default Subscriptions;
