import { api } from './api';

export interface LoyaltyTier {
  name: string;
  minPoints: number;
  dealId?: string | null;
}

export interface LoyaltyConfig {
  enabled: boolean;
  pointsPerAmount: number;
  amountPerPoint: number;
  redeemRupeesPer100: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
  tiers: LoyaltyTier[];
}

export interface CustomerLoyalty {
  enabled: boolean;
  availablePoints: number;
  totalPoints: number;
  earnedLast12Months: number;
  tier: string;
  nextTier: { name: string; pointsToGo: number } | null;
  redeemRupeesPer100: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
}

export const DEFAULT_TIER_NAMES = ['Bronze', 'Silver', 'Gold', 'Platinum'];

export const loyaltyService = {
  async getSettings(): Promise<LoyaltyConfig> {
    const res = await api.get<{ success: boolean; data: LoyaltyConfig }>('/loyalty/settings');
    return res.data;
  },
  async updateSettings(cfg: LoyaltyConfig): Promise<LoyaltyConfig> {
    const res = await api.put<{ success: boolean; data: LoyaltyConfig }>('/loyalty/settings', cfg);
    return res.data;
  },
  async getCustomer(customerId: string): Promise<CustomerLoyalty> {
    const res = await api.get<{ success: boolean; data: CustomerLoyalty }>(`/loyalty/customers/${customerId}`);
    return res.data;
  },
};
