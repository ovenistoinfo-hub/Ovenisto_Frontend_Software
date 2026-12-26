import { api } from "./api";

export type FeedbackStatus = "none" | "new" | "awaiting_approval" | "resolved";
export type ActionKind = "call" | "refund" | "free_item" | "discount";

export interface FeedbackAction {
  id: string;
  kind: ActionKind;
  note: string;
  cost: number;
  byName: string;
  createdAt: string;
  decision: "pending" | "approved" | "rejected";
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
}

export interface FeedbackRecord {
  id: string;
  overall: number;
  delivery: number | null;
  items: { orderItemId: string; name: string; liked: boolean }[];
  reasons: string[];
  reasonText: string;
  comment: string | null;
  pointsGiven: number;
  status: FeedbackStatus;
  createdAt: string;
  outletName: string | null;
  order: {
    id: string; orderNumber: string; type: string; total: number; customerId: string | null;
    customerName: string | null; phone: string | null; createdAt: string; rider: string | null;
  };
  /** Oldest first: everything done about the complaint, refused offers included. */
  actions: FeedbackAction[];
}

export interface FeedbackList {
  summary: {
    days: number; count: number; average: number | null; compensation: number;
    reasons: { key: string; label: string; count: number }[];
  };
  rows: FeedbackRecord[];
}

export const feedbackService = {
  /** Always fresh: website customers write these, so nothing in this app clears the GET cache. */
  async list(): Promise<FeedbackList> {
    api.clearCache("/feedback");
    const res = await api.get<{ success: boolean; data: FeedbackList }>("/feedback");
    return res.data;
  },
  async addAction(id: string, body: { kind: ActionKind; note: string; cost: number }): Promise<string> {
    const res = await api.post<{ success: boolean; message: string }>(`/feedback/${id}/actions`, body);
    return res.message;
  },
  async decide(id: string, approve: boolean, note?: string): Promise<string> {
    const res = await api.post<{ success: boolean; message: string }>(`/feedback/${id}/decision`, { approve, ...(note ? { note } : {}) });
    return res.message;
  },
};
