import { afterEach, expect, it, vi } from 'vitest';
import { read, write, utils } from 'xlsx';
import api from '../../APIs/api';
import { ledgerWorkbook } from './exportLedger';

afterEach(() => vi.restoreAllMocks());

function page(page: number, totalCount = 1001) {
  const start = (page-1)*100;
  const items = Array.from({length:Math.min(100,totalCount-start)}, (_,i) => ({
    amount: 125.5, transactionId: 'tx-'+(start+i), status:'Success', date:'2026-12-13T07:00:00Z',
  }));
  return { data:{data:{ledger:{page, items, totalCount, totalPages:Math.ceil(totalCount/100)}}} };
}

it('exports every page as a readable workbook with numeric amounts', async () => {
  const get = vi.spyOn(api,'get');
  for (let i=1;i<=11;i++) get.mockResolvedValueOnce(page(i));
  const workbook = await ledgerWorkbook();
  expect(get).toHaveBeenLastCalledWith('/admin/reports/subscriptions',{params:{pageNumber:11,pageSize:100}});
  const file = read(write(workbook, {bookType:'xlsx', type:'array'}),{type:'array'});
  const rows = utils.sheet_to_json<[string,number,string,string]>(file.Sheets[file.SheetNames[0]],{header:1});
  expect(rows).toHaveLength(1002);
  expect(rows.slice(1).reduce((total,row)=>total+row[1],0)).toBe(125625.5);
  expect(rows.at(-1)).toEqual(['tx-1000',125.5,'2026-12-13T07:00:00Z','Success']);
});

it('refuses a partial export when the ledger changes', async () => {
  vi.spyOn(api,'get').mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2,1010));
  await expect(ledgerWorkbook()).rejects.toThrow();
});
