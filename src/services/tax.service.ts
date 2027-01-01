/**
 * Sales tax authority: the branch's bills go to PRA (Punjab) by themselves (backend modules/tax).
 */
import { api } from './api';

export type TaxMode = 'off' | 'test' | 'live';

export interface TaxSetup {
  authority: string;
  mode: TaxMode;
  posId: string;
  /** The token itself is never sent back. */
  hasToken: boolean;
  pctCode: string;
  liveSince: string | null;
  sent: number;
  waiting: number;
  rejected: number;
  lastProblem: { usin: string; error: string } | null;
}

/** What a bill prints. `waiting` = paid, but PRA has not answered yet. */
export interface BillTax {
  state: 'off' | 'unpaid' | 'waiting' | 'ready';
  test: boolean;
  fiscalNumber: string | null;
  verifyUrl: string | null;
}

const query = (outletId?: string) => (outletId ? `?outletId=${encodeURIComponent(outletId)}` : '');

export const taxService = {
  async get(outletId?: string): Promise<TaxSetup> {
    return (await api.getFresh<{ data: TaxSetup }>(`/tax/setup${query(outletId)}`)).data;
  },
  async save(input: { mode: TaxMode; posId: string; token?: string; pctCode: string }, outletId?: string): Promise<TaxSetup> {
    return (await api.put<{ data: TaxSetup }>(`/tax/setup${query(outletId)}`, input)).data;
  },
  async test(outletId?: string): Promise<{ fiscalNumber: string }> {
    return (await api.post<{ data: { fiscalNumber: string } }>(`/tax/test${query(outletId)}`, {})).data;
  },
  async resend(outletId?: string): Promise<TaxSetup> {
    return (await api.post<{ data: TaxSetup }>(`/tax/resend${query(outletId)}`, {})).data;
  },
  /** Reports the bill first if it is due, so this can take a few seconds. */
  async forBill(orderNumber: string): Promise<BillTax> {
    return (await api.post<{ data: BillTax }>(`/tax/bill/${encodeURIComponent(orderNumber)}`, {})).data;
  },
};
