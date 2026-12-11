import { api } from './api';
import type { Segment } from '@/components/crm/SegmentBadge';

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  customerType: string;
  loyaltyPoints: number;
  totalOrders: number;
  totalSpent: number;
  outstandingDue: number;
  lastOrder: string | null;
  createdAt: string;
  /** Computed group, or null when the customer has no completed order yet (list and detail endpoints only). */
  segment?: Segment | null;
  /** Loyalty tier and points, when the branch has points on and the customer has earned any. */
  loyalty?: { tier: string; points: number } | null;
  /** Staff labels and whether the customer said yes to offers (CRM). */
  tags?: string[];
  marketingConsent?: boolean;
}

export interface CreateCustomerInput {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  customerType?: string;
}

export const customerService = {
  async getCustomers(params?: { search?: string; customerType?: string; segment?: string; limit?: number; page?: number; from?: string; to?: string }) {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.customerType) qs.set('customerType', params.customerType);
    if (params?.segment) qs.set('segment', params.segment);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.page) qs.set('page', String(params.page));
    // Optional activity window -- when set, Orders/Total Spent/Due reflect just that period and
    // customers with no order in it are excluded (see customer.controller.ts's getCustomers).
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    return api.get<{ success: boolean; data: CustomerRecord[]; meta: { page: number; limit: number; total: number; totalPages: number } }>(`/customers${qs.toString() ? `?${qs}` : ''}`);
  },

  async getCustomer(id: string): Promise<CustomerRecord> {
    const res = await api.get<{ success: boolean; data: CustomerRecord }>(`/customers/${id}`);
    return res.data;
  },

  async createCustomer(data: CreateCustomerInput): Promise<CustomerRecord> {
    const res = await api.post<{ success: boolean; data: CustomerRecord }>('/customers', data);
    return res.data;
  },

  async updateCustomer(id: string, data: Partial<CreateCustomerInput>): Promise<CustomerRecord> {
    const res = await api.put<{ success: boolean; data: CustomerRecord }>(`/customers/${id}`, data);
    return res.data;
  },

  async deleteCustomer(id: string): Promise<void> {
    await api.delete(`/customers/${id}`);
  },
};
