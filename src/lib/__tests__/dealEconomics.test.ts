import { describe, expect, it } from "vitest";
import { dealEconomics } from "../dealEconomics";

const item = (id: string, price: number, costPrice: number, categoryId: string | null = null) =>
  ({ id, price, costPrice, categoryId, variants: [] }) as any;
const menu = [item("a", 600, 200, "cat"), item("b", 400, 100, "cat")];
const deal = (x: object) => ({ components: [], bogoItems: [], optionGroups: [], applicableItems: [], applicableCategories: [], ...x }) as any;

describe("dealEconomics", () => {
  it("prices a combo against its menu parts", () => {
    const e = dealEconomics(deal({ type: "combo", price: 800, components: [{ menuItemId: "a", qty: 1 }, { menuItemId: "b", qty: 1 }] }), menu)!;
    expect(e).toMatchObject({ regular: 1000, discount: 200, dealPrice: 800, cost: 300, profit: 500, marginPct: 62.5 });
  });

  it("charges for the buy side only on Buy X Get Y", () => {
    const e = dealEconomics(deal({ type: "buy_x_get_y", bogoItems: [{ role: "BUY", menuItemId: "a", qty: 1 }, { role: "GET", menuItemId: "b", qty: 1 }] }), menu)!;
    expect(e).toMatchObject({ regular: 1000, dealPrice: 600, discount: 400, cost: 300, profit: 300 });
  });

  it("takes Rs. off each item, up to the cap, on an average dish", () => {
    const e = dealEconomics(deal({ type: "percentage", flatDiscount: 80, maxDiscount: 50, applicableCategories: ["cat"] }), menu)!;
    expect(e).toMatchObject({ regular: 500, discount: 50, dealPrice: 450, cost: 150 });
  });

  it("has no cost for a whole-order deal, and no answer for a Customizable side", () => {
    const e = dealEconomics(deal({ type: "promo_code", minSpend: 2000, flatDiscount: 300 }), menu)!;
    expect(e).toMatchObject({ regular: 2000, dealPrice: 1700, cost: null, profit: null, marginPct: null });
    expect(dealEconomics(deal({ type: "buy_x_get_y", optionGroups: [{ bogoSide: "GET" }], bogoItems: [{ role: "BUY", menuItemId: "a", qty: 1 }] }), menu)).toBeNull();
  });
});
