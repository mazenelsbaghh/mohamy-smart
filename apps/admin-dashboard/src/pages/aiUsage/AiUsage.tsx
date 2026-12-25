import { LoadingState } from '@mohamy/shared-ui';
import { CustomButton, Container, CustomTable } from'@mohamy/shared-ui';
import { useEffect, useState } from"react";
import { useAppDispatch, useAppSelector } from"../../redux/hooks";
import { useNavigate } from"react-router-dom";
import type { ReactNode } from"react";

import HeadTitle from"../../components/public/headTitle/HeadTitle";
import StatsCard from"../../components/public/statsCards/StatsCard";
import WorkflowAnalytics from './WorkflowAnalytics';
import SubTitle from"../../components/public/subTitle/SubTitle";

import { Pagination } from"@heroui/react";
import { FaDollarSign, FaRobot, FaFileAlt, FaChartBar, FaCoins } from"react-icons/fa";
import { setDateRange } from"../../redux/aiUsage/aiUsageSlice";
import { Input } from"@heroui/react";

import fetchAiUsageSummary from"../../redux/aiUsage/thunk/fetchAiUsageSummary";
import fetchModelUsage from"../../redux/aiUsage/thunk/fetchModelUsage";
import fetchLawyerUsage from"../../redux/aiUsage/thunk/fetchLawyerUsage";
import"./AiUsage.css";
import AdminFilterToolbar from"../../components/adminFilters/AdminFilterToolbar";
import { recordMatchesAdminSearch } from"../../components/adminFilters/adminFilterUtils";

const lawyerColumns = [
 { key:"lawyerName", label:"الاسم" },
 { key:"aiCostUsd", label:"تكلفة AI" },
 { key:"ocrCostUsd", label:"تكلفة OCR" },
 { key:"totalCostUsd", label:"الإجمالي" },
 { key:"totalRequests", label:"الطلبات" },
];

const modelColumns = [
 { key:"displayName", label:"النموذج" },
 { key:"requestCount", label:"عدد الطلبات" },
 { key:"totalCostUsd", label:"التكلفة ($)" },
];

const formatCost = (value: number) => `$${value.toFixed(4)}`;

const AiUsage = () => {
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const { summary, lawyers, modelUsage, dateFrom, dateTo, isLoadingLawyers, lawyerPages, lawyerCount, isLoadingModels, isLoadingSummary, error } = useAppSelector(
 (state) => state.aiUsage
 );
 const [localFrom, setLocalFrom] = useState(dateFrom ||"");
 const [localTo, setLocalTo] = useState(dateTo ||"");
 const [page, setPage] = useState(1);
 const [searchQuery, setSearchQuery] = useState("");
 const [refresh, setRefresh] = useState(0);
 const invalidRange = Boolean(localFrom && localTo && localFrom > localTo);

 useEffect(() => {
   const range = { from: dateFrom || undefined, to: dateTo || undefined };
   const totals = dispatch(fetchAiUsageSummary(range));
   const models = dispatch(fetchModelUsage(range));
   return () => { totals.abort(); models.abort(); };
 }, [dispatch, dateFrom, dateTo, refresh]);

 useEffect(() => {
   const request = dispatch(fetchLawyerUsage({
     pageNumber: page, pageSize: 50, from: dateFrom || undefined, to: dateTo || undefined,
     search: searchQuery.trim() || undefined,
   }));
   return () => request.abort();
 }, [dispatch, dateFrom, dateTo, page, searchQuery, refresh]);

 const handleFilter = () => {
   if (invalidRange) return;
   setPage(1);
   setRefresh(n => n + 1);
   dispatch(setDateRange({ from: localFrom || null, to: localTo || null }));
 };

 const filteredModelUsage = modelUsage.filter((m) =>
 recordMatchesAdminSearch(searchQuery, [
 m.displayName,
 m.modelIdentifier,
 m.requestCount,
 m.totalCostUsd,
 ])
 );

 const lawyerTableData = lawyers.map((l) => ({
 key: String(l.lawyerId),
 lawyerName: (
 <span
 className="cursor-pointer text-[var(--blue-color)] hover:underline"
 onClick={() => navigate(`/ai-usage/${l.lawyerId}`)}
 >
 {l.lawyerName ||"غير معروف"}
 </span>
 ) as ReactNode,
 aiCostUsd: formatCost(l.aiCostUsd),
 ocrCostUsd: formatCost(l.ocrCostUsd),
 totalCostUsd: formatCost(l.totalCostUsd),
 totalRequests: l.totalRequests,
 }));

 const modelTableData = filteredModelUsage.map((m, idx) => ({
 key: String(m.modelIdentifier || idx),
 displayName: m.displayName || m.modelIdentifier,
 requestCount: m.requestCount,
 totalCostUsd: m.requestCount > 0 && m.totalCostUsd === 0 && /^(gpt-|o\d)/.test(m.modelIdentifier)
   ? 'غير متاح' : formatCost(m.totalCostUsd),
 }));
 return (
 <section className="ai-usage">
 <Container>
 <HeadTitle title="تكاليف الذكاء الاصطناعي" />

 <div className="flex flex-wrap items-end gap-3 mb-6 office-panel">
 <div className="flex-1 min-w-[200px]">
 <Input
 type="date"
 label="من تاريخ"
 labelPlacement="outside"
 value={localFrom}
 onValueChange={setLocalFrom}
 variant="bordered"
 />
 </div>
 <div className="flex-1 min-w-[200px]">
 <Input
 type="date"
 label="إلى تاريخ"
 labelPlacement="outside"
 value={localTo}
 onValueChange={setLocalTo}
 variant="bordered"
 />
 </div>
 <div className="flex-shrink-0">
 <CustomButton
 type="button"
 text="تطبيق الفلتر"
 onClick={handleFilter}
 color="primary"
 radius="md"
 size="md"
 />
 </div>
 </div>

 {invalidRange && <p role="alert">تاريخ البداية يجب ألا يتجاوز تاريخ النهاية.</p>}
 {error && <p role="alert">{error}</p>}
 <AdminFilterToolbar
   searchValue={searchQuery}
   onSearchChange={query => { setPage(1); setSearchQuery(query); }}
   searchPlaceholder="ابحث باسم المحامي أو النموذج..."
   totalCount={lawyerCount + filteredModelUsage.length}
   isFiltering={Boolean(searchQuery.trim())}
   onReset={() => { setPage(1); setSearchQuery(""); }}
 />
 {isLoadingSummary && <LoadingState />}
 <div className="stats-grid">
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaDollarSign />}
 iconColor="var(--main-color)"
 text="إجمالي التكلفة"
 number={summary?.totalCostUsd ?? "—"}
 />
 </div>
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaRobot />}
 iconColor="#34BF49"
 text="تكلفة AI"
 number={summary?.aiCostUsd ?? "—"}
 />
 </div>
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaFileAlt />}
 iconColor="#06B6D4"
 text="تكلفة OCR"
 number={summary?.ocrCostUsd ?? "—"}
 />
 </div>
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaChartBar />}
 iconColor="#F59E0B"
 text="إجمالي الطلبات"
 number={summary?.totalRequests ?? "—"}
 />
 </div>
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaCoins />}
 iconColor="#8B5CF6"
 text="النقاط المخصومة"
 number={summary?.chargedPoints ?? "—"}
 />
 </div>
 <div className="stats-grid-item">
 <StatsCard
 icon={<FaCoins />}
 iconColor="#06B6D4"
 text="محاولات بدون خصم"
 number={summary?.noChargePointTransactions ?? "—"}
 />
 </div>
 </div>

 <WorkflowAnalytics refresh={refresh} />
 <div className="ai-usage-table-section">
 <SubTitle title="تفصيل النماذج" />
 {modelUsage.some(m => /^(gpt-|o\d)/.test(m.modelIdentifier)) && (
   <p className="mb-3">تكلفة OpenAI تقديرية وفق أسعار النصوص القياسية. الإجمالي يستبعد النماذج التي لم يُضف سعرها بعد.</p>
 )}
 {isLoadingModels ? <LoadingState variant="table" /> : modelTableData.length > 0 ? (
 <div className="ai-usage-panel">
 <CustomTable data={modelTableData} columns={modelColumns} />
 </div>
 ) : (
 <div className="ai-usage-panel empty-state">لا توجد بيانات للنماذج</div>
 )}
 </div>

 <div className="ai-usage-table-section">
 <SubTitle title="تكاليف المحامين" />
 {isLoadingLawyers ? <LoadingState variant="table" /> : lawyerTableData.length > 0 ? (
 <div className="ai-usage-panel">
 <CustomTable data={lawyerTableData} columns={lawyerColumns} />
 {lawyerPages > 1 && <Pagination className="mt-6" page={page} total={lawyerPages} onChange={setPage} />}
 </div>
 ) : (
 <div className="ai-usage-panel empty-state">لا توجد بيانات للمحامين</div>
 )}
 </div>
 </Container>
 </section>
 );
};

export default AiUsage;
