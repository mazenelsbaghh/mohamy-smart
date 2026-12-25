import { LoadingState } from '@mohamy/shared-ui';
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from"recharts";
import { useEffect } from"react";
import { useDispatch, useSelector } from"react-redux";
import type { RootState, AppDispatch } from"../../redux/store";
import fetchRevenueReport from"../../redux/reports/thunk/fetchRevenueReport";

const SubscriptionsChart = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { monthlyReport: revenueReport, monthlyError: errorRevenue } = useSelector((state: RootState) => state.reports);

 useEffect(() => {
   dispatch(fetchRevenueReport('Monthly'));
 }, [dispatch]);

 if (errorRevenue) return <button onClick={() => dispatch(fetchRevenueReport('Monthly'))}>تعذّر تحميل الإيرادات · إعادة المحاولة</button>;
 if (!revenueReport) return <LoadingState />;
 if (!revenueReport?.dataPoints?.length) return <p>لا توجد مدفوعات ناجحة لعرضها.</p>;

 const data = revenueReport.dataPoints.map((point) => ({
 month: point.label,
 subscriptions: point.amount,
 }));

 return (
 <ResponsiveContainer width={'100%'} height={'100%'}>
 <AreaChart data={data} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
 <defs>
 <linearGradient id="colorGradient" x1="0" y1="0" x2="0" y2="1">
 <stop offset="5%" stopColor="var(--main-color)" stopOpacity={0.6} />
 <stop offset="90%" stopColor="var(--main-color)" stopOpacity={0} />
 </linearGradient>
 </defs>
 <XAxis dataKey="month" />
 <YAxis />
 <Tooltip />
 <CartesianGrid strokeDasharray="3 3" stroke="#DFE5EE" />
 <Area
 type="monotone"
 name="الإيرادات (ج.م)" dataKey="subscriptions"
 stroke="none"
 fill="url(#colorGradient)"
 />
 <Line
 type="monotone"
 name="الإيرادات (ج.م)" dataKey="subscriptions"
 stroke="var(--main-color)"
 strokeWidth={3}
 dot={{ r: 5, strokeWidth: 2, fill:"#fff" }}
 activeDot={{ r: 7 }}
 />
 </AreaChart>
 </ResponsiveContainer>
 );
};

export default SubscriptionsChart;
