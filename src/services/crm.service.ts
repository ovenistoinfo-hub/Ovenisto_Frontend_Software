import { api } from './api';
import type { Segment } from '@/components/crm/SegmentBadge';

export interface CrmConfig {
  newDays: number;
  vipOrders: number;
  vipSpend: number | null;
  atRiskDays: number;
  lostDays: number;
}

export const DEFAULT_CRM_CONFIG: CrmConfig = { newDays: 30, vipOrders: 10, vipSpend: null, atRiskDays: 30, lostDays: 60 };

type GroupCounts = Record<Segment | 'all', number>;

export interface CrmOverview {
  config: CrmConfig;
  segments: {
    counts: GroupCounts;
    /** 7 samples over the last 30 days, oldest first */
    trend: Record<Segment | 'all', number[]>;
    /** today minus 30 days ago */
    delta: GroupCounts;
  };
  whoToCall: {
    customerId: string;
    name: string;
    phone: string | null;
    segment: 'atRisk' | 'lost';
    daysQuiet: number;
    totalSpent: number;
  }[];
  report: {
    totalCustomersActive: number;
    newCustomers: number;
    returningCustomers: number;
    totalOrders: number;
    totalRevenue: number;
    avgOrderValue: number;
    repeatRatePct: number;
    ordersPerCustomer: number;
    trend: { date: string; newCustomers: number }[];
    topCustomers: { customerId: string | null; name: string; orders: number; spent: number; isNew: boolean; segment: Segment | null }[];
    habits: {
      busiestDay: { label: string; pct: number } | null;
      busiestTime: { label: string; pct: number } | null;
      favouriteCategory: { label: string; pct: number } | null;
    };
  };
}

export const crmService = {
  async getOverview(params: { from: string; to: string }): Promise<CrmOverview> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    const res = await api.get<{ success: boolean; data: CrmOverview }>(`/crm/overview?${q.toString()}`);
    return res.data;
  },
};
