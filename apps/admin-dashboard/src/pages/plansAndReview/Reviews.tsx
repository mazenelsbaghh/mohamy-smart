import { LoadingState } from '@mohamy/shared-ui';
import { Container } from'@mohamy/shared-ui';
import { useEffect, useState } from"react";
import { useAppDispatch, useAppSelector } from"../../redux/hooks";
import ReviewCard from"../../components/pagesComponents/plansAndReview/ReviewCard";
import HeadTitle from"../../components/public/headTitle/HeadTitle";
import { Pagination } from"@heroui/react";
import fetchReviews from"../../redux/reviews/thunk/fetchReviews";
import AdminFilterToolbar from"../../components/adminFilters/AdminFilterToolbar";


const Reviews = () => {
 const dispatch = useAppDispatch();
 const { list: reviews, isLoading, error, totalPages, totalRecords, revision } = useAppSelector(
 (state) => state.reviews
 );
 const [searchQuery, setSearchQuery] = useState("");
 const [statusFilter, setStatusFilter] = useState("");

 const [page, setPage] = useState(1);
 const [retry, setRetry] = useState(0);
 const isFiltering = Boolean(searchQuery.trim() || statusFilter);

 useEffect(() => {
   const request = dispatch(fetchReviews({
     pageNumber: page, status: statusFilter || undefined, search: searchQuery.trim() || undefined,
   }));
   void request.then(action => {
     if (fetchReviews.fulfilled.match(action) && page > 1 && page > action.payload.totalPages)
       setPage(Math.max(1, action.payload.totalPages));
   });
   return () => request.abort();
 }, [dispatch, page, searchQuery, statusFilter, revision, retry]);

 return (
 <section className="reviews">
 <Container>
 <HeadTitle title="إدارة تقييمات العملاء" />
 <p className="mb-5">الموافقة تسجّل قبول التقييم. يختار فريق التحرير الآراء المنشورة على الموقع بشكل منفصل.</p>
 <AdminFilterToolbar
 searchValue={searchQuery}
 onSearchChange={query => { setPage(1); setSearchQuery(query); }}
 searchPlaceholder="ابحث بالمراجع، المحامي، التعليق..."
 totalCount={totalRecords}
 isFiltering={isFiltering}
 onReset={() => {
 setPage(1);
 setSearchQuery("");
 setStatusFilter("");
 }}
 filters={[
 {
 key:"status",
 label:"الحالة",
 value: statusFilter,
 onChange: status => { setPage(1); setStatusFilter(status); },
 options: [
 { value:"", label:"الكل" },
 { value:"Approved", label:"مقبولة" },
 { value:"Rejected", label:"مرفوضة" },
 { value:"Pending", label:"قيد المراجعة" },
 ],
 },
 ]}
 />
 {isLoading ? <LoadingState variant="table" /> : error ? (
   <div role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>إعادة المحاولة</button></div>
 ) : reviews.length === 0 ? (
 <div className="flex flex-col items-center justify-center min-h-[30vh] gap-2">
 <p className="text-lg app-text-subtle">{isFiltering ? "لا توجد تقييمات مطابقة للفلاتر الحالية" : "لا توجد تقييمات حتى الآن"}</p>
 </div>
 ) : (
 <div className="admin-plans-grid">
 {reviews.map((review) => (
 <div key={review.id} className="min-w-0">
 <ReviewCard review={review} />
 </div>
 ))}
 </div>
 )}
 {!isLoading && !error && totalPages > 1 &&
   <Pagination className="mt-6" page={page} total={totalPages} onChange={setPage} />}
 </Container>
 </section>
 );
};

export default Reviews;
