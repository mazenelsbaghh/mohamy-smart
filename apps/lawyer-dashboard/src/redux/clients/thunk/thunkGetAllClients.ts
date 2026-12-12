import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { axiosErrorHandler } from"@mohamy/shared-api";
import type { TClient } from"../../../types/types";

type TResponse = {
 statusCode: number;
 meta: null;
 succeeded: boolean;
 message: string;
 errors: string[];
 data: {
 items: TClient[];
 page: number;
 pageSize: number;
 totalCount: number;
 totalPages: number;
 };
};

type TPropsData = {
 pageNumber: number;
 pageSize: number;
 lawyerId: string;
 searchQuery?: string;
}


const thunkGetAllClients = createAsyncThunk('clients/thunkGetAllClients', async ({ pageNumber, pageSize, lawyerId, searchQuery }: TPropsData, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const res = await api.get<TResponse>('/Client', {
 signal: thunkAPI.signal,
 params: {
 pageNumber,
 pageSize,
 lawyerId, searchQuery,
 }
 });
 return res.data.data
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkGetAllClients;
