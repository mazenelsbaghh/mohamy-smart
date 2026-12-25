import'./plansAndReview.css';
import { OfficeButton } from '@mohamy/shared-ui/office';
import { FaStar } from"react-icons/fa";
import { useDispatch } from"react-redux";
import type { AppDispatch } from"../../../redux/store";
import type { TReview } from"../../../redux/reviews/thunk/fetchReviews";
import updateReviewStatus from"../../../redux/reviews/thunk/updateReviewStatus";

type TReviewCardProps = {
 review: TReview;
};

const ReviewCard = ({ review }: TReviewCardProps) => {
 const dispatch = useDispatch<AppDispatch>();

 return (
   <article className="office-panel review-card">
     <h4>{review.reviewerName}</h4>
     {review.reviewerRole && <h5>{review.reviewerRole}</h5>}
     <div className="stars" role="img" aria-label={review.rating + " من 5"}>
       {[1,2,3,4,5].map(star => <FaStar key={star} aria-hidden color={star <= review.rating ? 'currentColor' : 'var(--office-line)'} />)}
     </div>
     <p>{review.comment}</p>
     <small>المحامي · {review.lawyerName || "غير معروف"}</small>
     <footer>
       {review.status === 'Approved' ? <strong>تم القبول</strong> :
         <OfficeButton secondary onClick={() => dispatch(updateReviewStatus({ id: review.id, status: 'Approved' }))}>قبول</OfficeButton>}
       {review.status === 'Rejected' ? <strong>تم الرفض</strong> :
         <OfficeButton secondary danger onClick={() => dispatch(updateReviewStatus({ id: review.id, status: 'Rejected' }))}>رفض</OfficeButton>}
     </footer>
   </article>
 );
};

export default ReviewCard;
