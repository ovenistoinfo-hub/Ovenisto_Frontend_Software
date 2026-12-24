import { describe, expect, it } from "vitest";
import { maxRedeemablePoints, rupeesForPoints } from "./loyalty";

const rules = { redeemRupeesPer100: 10, minRedeemPoints: 100, maxRedeemPercent: 50 };

describe("loyalty client mirror", () => {
  it("converts points to rupees", () => expect(rupeesForPoints(250, 10)).toBe(25));
  it("returns 0 below the minimum or on an empty bill", () => {
    expect(maxRedeemablePoints(50, 1000, rules)).toBe(0);
    expect(maxRedeemablePoints(500, 0, rules)).toBe(0);
  });
  it("caps by balance, bill share and 100s (same cases as the server tests)", () => {
    expect(maxRedeemablePoints(1000, 1000, rules)).toBe(1000);
    expect(maxRedeemablePoints(5000, 200, rules)).toBe(1000);
    expect(maxRedeemablePoints(5000, 100, rules)).toBe(500);
    expect(maxRedeemablePoints(350, 10000, rules)).toBe(300);
  });
});
