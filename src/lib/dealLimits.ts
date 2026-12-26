import type { DealInput, DealRecord, DealTypeValue } from "@/services/deal.service";

export const CUSTOMER_GROUPS = [["new", "New"], ["regular", "Regular"], ["vip", "VIP"], ["atRisk", "At risk"], ["lost", "Lost"], ["corporate", "Corporate"], ["member", "Loyalty members"]] as const;
export const groupLabel = (key: string) => CUSTOMER_GROUPS.find(([k]) => k === key)?.[1] ?? key;

/** The limit fields as the form holds them: strings, because empty must stay empty. */
export interface DealLimits {
  itemOff: string;
  maxDiscount: string;
  maxUses: string;
  maxUsesPerCustomer: string;
  usePeriod: "" | "day" | "month";
  priority: string;
  customerGroups: string[];
  availableWebsite: boolean;
  excludedCategories: string[];
  excludedItems: string[];
}

export const EMPTY_LIMITS: DealLimits = {
  itemOff: "", maxDiscount: "", maxUses: "", maxUsesPerCustomer: "", usePeriod: "", priority: "5",
  customerGroups: [], availableWebsite: true, excludedCategories: [], excludedItems: [],
};

const text = (v: number | null | undefined) => (v != null ? String(v) : "");
const num = (v: string) => (Number(v) > 0 ? Number(v) : null);

export function limitsFromDeal(d: DealRecord): DealLimits {
  return {
    itemOff: d.type === "percentage" ? text(d.flatDiscount) : "",
    maxDiscount: text(d.maxDiscount),
    maxUses: text(d.maxUses),
    maxUsesPerCustomer: text(d.maxUsesPerCustomer),
    usePeriod: d.usePeriod ?? "",
    priority: String(d.priority ?? 5),
    customerGroups: d.customerGroups ?? [],
    availableWebsite: d.availableWebsite ?? true,
    excludedCategories: d.excludedCategories ?? [],
    excludedItems: d.excludedItems ?? [],
  };
}

/** What a save sends on top of the format's own fields. */
export function limitsPayload(l: DealLimits, type: DealTypeValue): Partial<DealInput> {
  return {
    maxUses: num(l.maxUses),
    maxUsesPerCustomer: num(l.maxUsesPerCustomer),
    usePeriod: l.usePeriod || null,
    maxDiscount: num(l.maxDiscount),
    priority: num(l.priority) ?? 5,
    customerGroups: l.customerGroups,
    availableWebsite: l.availableWebsite,
    excludedCategories: l.excludedCategories,
    excludedItems: l.excludedItems,
    // A percentage deal set to "Rs. off each" sends the amount and no percentage.
    ...(type === "percentage" && num(l.itemOff) ? { flatDiscount: num(l.itemOff), discountPercent: null } : {}),
  };
}
