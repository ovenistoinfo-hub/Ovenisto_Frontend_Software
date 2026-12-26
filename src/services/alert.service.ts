import { api } from './api';

export type AlertKind =
  | 'cash_difference' | 'refund_due' | 'big_discount' | 'cancellation' | 'website_order' | 'kitchen_delay' | 'delivery_returned'
  | 'complaint' | 'low_stock' | 'expiring' | 'expired' | 'purchase_request' | 'demand' | 'booking' | 'inquiry' | 'leave'
  | 'account_request' | 'account_change';

export interface StaffAlert {
  id: string;
  kind: AlertKind;
  title: string;
  detail: string;
  /** null for a standing condition such as low stock. */
  at: string | null;
  /** One per row behind the alert: a key not seen before makes it new. */
  keys: string[];
  /** Set only for a Super Admin looking at every branch. */
  branch: string | null;
}

export const alertService = {
  /** The server decides what this person's role and branch get. Always fresh: the shared GET cache would hide news for 30 s. */
  async getAlerts(): Promise<StaffAlert[]> {
    api.clearCache('/alerts');
    const res = await api.get<{ success: boolean; data: StaffAlert[] }>('/alerts');
    return res.data;
  },
};
