import { createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../../APIs/api';
import { axiosErrorHandler } from '@mohamy/shared-api';
import type { AiPointTransaction } from '../../aiJobs/aiPointTypes';

const thunkGetAiPointHistory = createAsyncThunk('subscription/thunkGetAiPointHistory', async (pageNumber: number, thunkAPI) => {
  const { rejectWithValue, signal } = thunkAPI;
  try {
    const res = await api.get('/Subscription/ai-points/history', { signal, params: { pageNumber } });
    return { items: res.data.data as AiPointTransaction[], hasNextPage: Boolean(res.data.meta?.hasNextPage) };
  } catch (error) {
    return rejectWithValue(axiosErrorHandler(error));
  }
});

export default thunkGetAiPointHistory;
