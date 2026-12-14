import { describe, expect, it } from "vitest";
import { previewCart } from "./websitePreview";

const base = { subtotal: 2000, taxRate: 16, fee: 150, freeAbove: 2000, minOrder: 500, firstPct: 0 };

describe("previewCart", () => {
  it("is free when the cart reaches the threshold", () => {
    expect(previewCart(base)).toMatchObject({ tax: 320, deliveryFee: 0, total: 2320 });
  });
  it("judges free delivery after the discount and the minimum before it", () => {
    expect(previewCart({ ...base, firstPct: 10 })).toMatchObject({ discount: 200, deliveryFee: 150, total: 2238 });
    expect(previewCart({ ...base, subtotal: 520, firstPct: 10 }).meetsMinOrder).toBe(true);
  });
});
