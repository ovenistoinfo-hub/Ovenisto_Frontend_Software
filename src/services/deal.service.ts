/**
 * Deal Service - API calls for Deals & Combos
 */

import { api } from './api';

export interface DealComponentRecord {
  id: string;
  menuItemId: string;
  variantId: string | null;
  qty: number;
  displayOrder: number;
}

export interface DealOptionItemRecord {
  id: string;
  menuItemId: string;
  variantId: string | null;
  extraPrice: number;
  displayOrder: number;
}

export interface DealOptionGroupRecord {
  id: string;
  label: string;
  minSelections: number;
  maxSelections: number;
  displayOrder: number;
  options: DealOptionItemRecord[];
  /** null = an option_combo (Customizable) group. Set = this group is one
   *  buy_x_get_y side's "Customizable" mode (see DealInput's buyMode/getMode). */
  bogoSide?: 'BUY' | 'GET' | null;
}

export type DealTypeValue = 'combo' | 'option_combo' | 'percentage' | 'buy_x_get_y' | 'promo_code' | 'min_spend';

export interface DealRecord {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  image: string | null;
  type: DealTypeValue;
  price: number | null;
  dineInPrice: number | null;
  takeAwayPrice: number | null;
  deliveryPrice: number | null;
  foodpandaPrice: number | null;
  /** Per-channel discount-% overrides. Percentage deals: replaces discountPercent
   *  on that channel. Buy X Get Y deals: how much of the free item the deal covers
   *  there (base 100 = genuinely free). Null = fall back to the base figure. */
  /** Weekdays the deal runs, 0 = Sunday … 6 = Saturday. Empty = every day. */
  activeDays: number[];
  dineInPercent: number | null;
  takeAwayPercent: number | null;
  deliveryPercent: number | null;
  foodpandaPercent: number | null;
  isActive: boolean;
  status: string;
  outletIds: string[];
  /** Loyalty tier names allowed to use this deal; empty = everyone. */
  tiers: string[];
  /** Channel-availability gates, every deal type. Default true (server-side)
   *  so an existing deal keeps working unchanged. */
  availableDineIn: boolean;
  availableTakeaway: boolean;
  availableDelivery: boolean;
  validFrom: string;
  validTo: string | null;
  startTime: string | null;
  endTime: string | null;
  createdAt: string;
  updatedAt: string;
  components: DealComponentRecord[];
  /** Every option group on this deal — option_combo's own groups (bogoSide
   *  null) AND any buy_x_get_y side put in "Customizable" mode (bogoSide
   *  BUY/GET). Split by bogoSide when loading into the form's buyGroups/
   *  getGroups vs. optionGroups edit state. */
  optionGroups: DealOptionGroupRecord[];
  // percentage
  discountPercent: number | null;
  applicableItems: string[];
  applicableCategories: string[];
  // buy_x_get_y — each side is independently "fixed" (bogoItems is the real
  // shape; the flat fields below mirror its first row and are the whole
  // offer on deals saved before it existed) or "customizable" (a bogoSide-
  // tagged entry in optionGroups above — see buyMode/getMode on DealInput).
  bogoItems: DealBogoItemRecord[];
  buyItemId: string | null;
  /** Pins the offer to one size of the buy item. Null on deals saved before sizes were pinned. */
  buyVariantId: string | null;
  buyQty: number | null;
  getItemId: string | null;
  /** Pins the free side to one size. Null on legacy deals, whose giveaway the server caps. */
  getVariantId: string | null;
  getQty: number | null;
  // promo_code / min_spend (formerly one order_discount type, split by which
  // of the two the deal's own `type` now is — `code` above is only ever set
  // on a promo_code deal).
  minSpend: number | null;
  /** Flat Rs. off the order, or off each item on a percentage-format deal. Null = use discountPercent instead. */
  flatDiscount: number | null;
  /** Usage limits and targeting; null / empty = no limit. */
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  usePeriod: "day" | "month" | null;
  maxDiscount: number | null;
  customerGroups: string[];
  availableWebsite: boolean;
  priority: number;
  excludedCategories: string[];
  excludedItems: string[];
}

/** One item on one side of a Buy X Get Y offer. Both sides hold several. */
export interface DealBogoItemRecord {
  id: string;
  role: "BUY" | "GET";
  menuItemId: string;
  variantId: string | null;
  qty: number;
  displayOrder: number;
}

export interface DealBogoItemInput {
  menuItemId: string;
  variantId?: string | null;
  qty: number;
  displayOrder?: number;
}

export interface DealComponentInput {
  menuItemId: string;
  variantId?: string | null;
  qty: number;
  displayOrder?: number;
}

export interface DealOptionItemInput {
  menuItemId: string;
  variantId?: string | null;
  extraPrice?: number;
  displayOrder?: number;
}

export interface DealOptionGroupInput {
  label: string;
  minSelections: number;
  maxSelections: number;
  displayOrder?: number;
  options: DealOptionItemInput[];
}

export interface DealInput {
  name: string;
  code?: string | null;
  description?: string | null;
  image?: string | null;
  type: DealTypeValue;
  price?: number | null;
  dineInPrice?: number | null;
  takeAwayPrice?: number | null;
  deliveryPrice?: number | null;
  foodpandaPrice?: number | null;
  activeDays?: number[];
  dineInPercent?: number | null;
  takeAwayPercent?: number | null;
  deliveryPercent?: number | null;
  foodpandaPercent?: number | null;
  isActive?: boolean;
  outletIds?: string[];
  tiers?: string[];
  availableDineIn?: boolean;
  availableTakeaway?: boolean;
  availableDelivery?: boolean;
  validFrom: string;
  validTo?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  components?: DealComponentInput[];
  optionGroups?: DealOptionGroupInput[];
  // percentage
  discountPercent?: number | null;
  maxUses?: number | null;
  maxUsesPerCustomer?: number | null;
  usePeriod?: "day" | "month" | null;
  maxDiscount?: number | null;
  customerGroups?: string[];
  availableWebsite?: boolean;
  priority?: number;
  excludedCategories?: string[];
  excludedItems?: string[];
  applicableItems?: string[];
  applicableCategories?: string[];
  // buy_x_get_y — each side independently "fixed" (buyItems/getItems, the
  // flat all-required list) or "customizable" (buyGroups/getGroups, the same
  // shape option_combo's optionGroups uses). buyItemId/getItemId etc. are the
  // legacy single-item fixed form, still accepted.
  buyMode?: 'fixed' | 'customizable';
  getMode?: 'fixed' | 'customizable';
  buyItems?: DealBogoItemInput[];
  getItems?: DealBogoItemInput[];
  buyGroups?: DealOptionGroupInput[];
  getGroups?: DealOptionGroupInput[];
  buyItemId?: string | null;
  buyVariantId?: string | null;
  buyQty?: number | null;
  getItemId?: string | null;
  getVariantId?: string | null;
  getQty?: number | null;
  // promo_code / min_spend
  minSpend?: number | null;
  flatDiscount?: number | null;
}

export const dealService = {
  async getDeals(includeArchived = false): Promise<DealRecord[]> {
    const res = await api.get<{ success: boolean; data: DealRecord[] }>(
      `/deals${includeArchived ? '?includeArchived=true' : ''}`
    );
    return res.data;
  },

  async getDeal(id: string): Promise<DealRecord> {
    const res = await api.get<{ success: boolean; data: DealRecord }>(`/deals/${id}`);
    return res.data;
  },

  async createDeal(data: DealInput): Promise<DealRecord> {
    const res = await api.post<{ success: boolean; data: DealRecord }>('/deals', data);
    return res.data;
  },

  async updateDeal(id: string, data: DealInput): Promise<DealRecord> {
    const res = await api.put<{ success: boolean; data: DealRecord }>(`/deals/${id}`, data);
    return res.data;
  },

  async toggleDeal(id: string): Promise<DealRecord> {
    const res = await api.patch<{ success: boolean; data: DealRecord }>(`/deals/${id}/toggle`, {});
    return res.data;
  },

  async deleteDeal(id: string): Promise<string | undefined> {
    const res = await api.delete<{ success: boolean; message?: string }>(`/deals/${id}`);
    return res.message;
  },
};
