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

export interface CrmFollowUp {
  id: string;
  reason: string;
  dueDate: string; // YYYY-MM-DD
  status: 'open' | 'done';
  overdue: boolean;
  createdByName: string;
  doneByName: string | null;
  doneAt: string | null;
}

/** One line of "Who to call": a planned call (followUp set) or a customer who has gone quiet. */
export interface CallRow {
  customerId: string;
  name: string;
  phone: string | null;
  segment: Segment | null;
  daysQuiet: number | null;
  totalSpent: number;
  followUp: { id: string; reason: string; dueDate: string; overdue: boolean; assignedTo: string | null } | null;
}

export interface CrmNote { id: string; text: string; authorName: string; createdAt: string; mine: boolean }

export interface CrmBooking {
  kind: 'reservation' | 'event';
  id: string;
  title: string;
  date: string;
  time: string | null;
  source: string;
  status: string;
}

export interface CrmOverview {
  config: CrmConfig;
  segments: {
    counts: GroupCounts;
    /** 7 samples over the last 30 days, oldest first */
    trend: Record<Segment | 'all', number[]>;
    /** today minus 30 days ago */
    delta: GroupCounts;
  };
  whoToCall: CallRow[];
  /** Null when the branch has loyalty points off. */
  loyalty: {
    tiers: { name: string; customers: number; points: number }[];
    members: number;
    earned: number;
    spent: number;
  } | null;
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

  async getNotes(customerId: string): Promise<CrmNote[]> {
    const res = await api.get<{ success: boolean; data: CrmNote[] }>(`/crm/customers/${customerId}/notes`);
    return res.data;
  },
  async addNote(customerId: string, text: string): Promise<CrmNote> {
    const res = await api.post<{ success: boolean; data: CrmNote }>(`/crm/customers/${customerId}/notes`, { text });
    return res.data;
  },
  async deleteNote(id: string): Promise<void> {
    await api.delete(`/crm/notes/${id}`);
  },

  async getFollowUps(customerId: string): Promise<CrmFollowUp[]> {
    const res = await api.get<{ success: boolean; data: CrmFollowUp[] }>(`/crm/customers/${customerId}/follow-ups`);
    return res.data;
  },
  async addFollowUp(customerId: string, input: { reason: string; dueDate: string }): Promise<CrmFollowUp> {
    const res = await api.post<{ success: boolean; data: CrmFollowUp }>(`/crm/customers/${customerId}/follow-ups`, input);
    return res.data;
  },
  async setFollowUpStatus(id: string, status: 'open' | 'done'): Promise<CrmFollowUp> {
    const res = await api.patch<{ success: boolean; data: CrmFollowUp }>(`/crm/follow-ups/${id}`, { status });
    return res.data;
  },
  async deleteFollowUp(id: string): Promise<void> {
    await api.delete(`/crm/follow-ups/${id}`);
  },

  async updateProfile(customerId: string, input: { addTag?: string; removeTag?: string; marketingConsent?: boolean }): Promise<{ id: string; tags: string[]; marketingConsent: boolean; marketingConsentAt: string | null }> {
    const res = await api.patch<{ success: boolean; data: { id: string; tags: string[]; marketingConsent: boolean; marketingConsentAt: string | null } }>(`/crm/customers/${customerId}/profile`, input);
    return res.data;
  },

  async getBookings(customerId: string): Promise<CrmBooking[]> {
    const res = await api.get<{ success: boolean; data: CrmBooking[] }>(`/crm/customers/${customerId}/bookings`);
    return res.data;
  },
};
