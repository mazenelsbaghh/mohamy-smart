import api from '../../APIs/api';
import type { TSubscriptionsReport, TSubscriptionLedger } from '../../redux/reports/thunk/fetchSubscriptionsReport';

export async function ledgerWorkbook() {
  const rows: TSubscriptionLedger[] = [];
  let expected: number | undefined;
  for (let pageNumber = 1; ; pageNumber++) {
    const { data } = await api.get<{data:TSubscriptionsReport}>('/admin/reports/subscriptions', {
      params: { pageNumber, pageSize: 100 }
    });
    const ledger = data.data.ledger;
    expected ??= ledger.totalCount;
    if (ledger.page !== pageNumber || expected !== ledger.totalCount || !Array.isArray(ledger.items)) {
      throw new Error('تغيّر سجل المدفوعات');
    }
    rows.push(...ledger.items);
    if (pageNumber >= ledger.totalPages || !ledger.items.length) break;
  }
  if (rows.length !== expected) throw new Error('سجل المدفوعات غير مكتمل');
  const { utils } = await import('xlsx');
  const workbook = utils.book_new();
  const sheet = utils.aoa_to_sheet([
    ['رقم المعاملة', 'المبلغ بالجنيه المصري', 'تاريخ السداد (UTC)', 'الحالة'],
    ...rows.map(row => [row.transactionId, row.amount, row.date, row.status]),
  ]);
  sheet['!cols'] = [26, 24, 32, 16].map(wch => ({ wch }));
  utils.book_append_sheet(workbook, sheet, 'المدفوعات الناجحة');
  return workbook;
}
