import { createAsyncThunk } from"@reduxjs/toolkit";
import { axiosErrorHandler } from"@mohamy/shared-api";
import api from"../../../APIs/api";
import { ADMIN_ROUTES } from"../../../APIs/routes";

export type TReview = {
 id: string;
 lawyerId: string;
 lawyerName: string;
 reviewerName: string;
 reviewerRole: string | null;
 rating: number;
 comment: string;
 status: string;
 created: string;
};

const fetchReviews = createAsyncThunk<
 { data: TReview[]; totalPages: number; totalRecords: number },
 { pageNumber: number; search?: string; status?: string },
 { rejectValue: string }
>("reviews/fetchReviews",
 async (params, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const res = await api.get(ADMIN_ROUTES.REVIEWS, { params, signal: thunkAPI.signal });
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export default fetchReviews;
