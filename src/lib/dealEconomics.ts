import type { DealRecord } from "@/services/deal.service";
import type { MenuItemRecord } from "@/services/menu.service";

/** One column of the "Breakdown (per deal)" table on the deal view. `cost`, `profit` and `marginPct` are null when unknown. */
export interface DealEconomics {
  /** What the example is: "1 deal", "an average dish in scope", "an order at the minimum". */
  basis: string;
  regular: number;
  discount: number;
  dealPrice: number;
  cost: number | null;
  profit: number | null;
  marginPct: number | null;
}

const unit = (item: MenuItemRecord | undefined, variantId?: string | null) => {
  if (!item) return null;
  const v = variantId ? item.variants?.find((x) => x.id === variantId) : undefined;
  return { price: Number(v?.price ?? item.price ?? 0), cost: Number(v?.costPrice ?? item.costPrice ?? 0) };
};

const build = (basis: string, regular: number, dealPrice: number, cost: number | null): DealEconomics => {
  const profit = cost == null ? null : dealPrice - cost;
  return {
    basis, regular, discount: Math.max(0, regular - dealPrice), dealPrice, cost, profit,
    marginPct: profit != null && dealPrice > 0 ? Math.round((profit / dealPrice) * 1000) / 10 : null,
  };
};

/** The money for one redemption of a deal at today's menu prices and recipe costs, or null when the format has no single answer. */
export function dealEconomics(deal: DealRecord, items: MenuItemRecord[]): DealEconomics | null {
  const find = (id: string | null) => items.find((i) => i.id === id);

  if (deal.type === "combo") {
    let regular = 0, cost = 0;
    for (const c of deal.components) {
      const u = unit(find(c.menuItemId), c.variantId);
      if (!u) return null;
      regular += u.price * c.qty;
      cost += u.cost * c.qty;
    }
    return deal.price != null && regular > 0 ? build("1 combo", regular, deal.price, cost) : null;
  }

  if (deal.type === "buy_x_get_y") {
    const rows = deal.bogoItems.length
      ? deal.bogoItems
      : [
          ...(deal.buyItemId ? [{ role: "BUY", menuItemId: deal.buyItemId, variantId: deal.buyVariantId, qty: deal.buyQty ?? 1 }] : []),
          ...(deal.getItemId ? [{ role: "GET", menuItemId: deal.getItemId, variantId: deal.getVariantId, qty: deal.getQty ?? 1 }] : []),
        ];
    if (deal.optionGroups.some((g) => g.bogoSide) || rows.length === 0) return null; // a Customizable side has no single answer
    let paid = 0, free = 0, cost = 0;
    for (const r of rows) {
      const u = unit(find(r.menuItemId), r.variantId);
      if (!u) return null;
      if (r.role === "BUY") paid += u.price * r.qty; else free += u.price * r.qty;
      cost += u.cost * r.qty;
    }
    return build("1 offer", paid + free, paid, cost);
  }

  if (deal.type === "percentage") {
    const inScope = items.filter((i) => deal.applicableItems.includes(i.id) || (i.categoryId && deal.applicableCategories.includes(i.categoryId)));
    const units = inScope.flatMap((i) => (i.variants?.length ? i.variants.map((v) => unit(i, v.id)!) : [unit(i)!]));
    if (units.length === 0) return null;
    const avg = (pick: (u: { price: number; cost: number }) => number) => units.reduce((s, u) => s + pick(u), 0) / units.length;
    const price = avg((u) => u.price);
    const off = deal.flatDiscount != null ? Math.min(deal.flatDiscount, price) : price * ((deal.discountPercent ?? 0) / 100);
    const capped = deal.maxDiscount ? Math.min(off, deal.maxDiscount) : off;
    return build("an average dish in scope", price, price - capped, avg((u) => u.cost));
  }

  if ((deal.type === "promo_code" || deal.type === "min_spend") && deal.minSpend) {
    const off = deal.flatDiscount != null ? deal.flatDiscount : deal.minSpend * ((deal.discountPercent ?? 0) / 100);
    const capped = deal.maxDiscount ? Math.min(off, deal.maxDiscount) : off;
    return build("an order at the minimum", deal.minSpend, deal.minSpend - Math.min(capped, deal.minSpend), null);
  }

  return null;
}
