// Client mirror of the backend's loyalty.helpers.ts (maxRedeemablePoints / rupeesForPoints).
// The server re-checks every redemption; this only drives the POS preview, so the figure on
// screen is the figure charged.

export interface RedeemRules {
  redeemRupeesPer100: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
}

/** Rs. that a points redemption takes off. */
export function rupeesForPoints(points: number, redeemRupeesPer100: number): number {
  return Math.floor((points / 100) * redeemRupeesPer100);
}

/** Most points a customer can spend on this bill: limited by balance and by maxRedeemPercent, in whole 100s; below the minimum it is 0. */
export function maxRedeemablePoints(available: number, billTotal: number, rules: RedeemRules): number {
  if (rules.redeemRupeesPer100 <= 0 || available < rules.minRedeemPoints || billTotal <= 0) return 0;
  const maxRupees = Math.floor((billTotal * rules.maxRedeemPercent) / 100);
  const byBill = Math.floor((maxRupees / rules.redeemRupeesPer100) * 100);
  const points = Math.min(available, byBill);
  const rounded = points - (points % 100);
  return rounded >= rules.minRedeemPoints ? rounded : 0;
}
