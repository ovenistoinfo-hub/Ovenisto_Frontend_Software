import { describe, expect, it } from "vitest";
import { changePct, comparisonRanges } from "../comparePeriods";

describe("comparisonRanges", () => {
  it("sets the month so far against the same days of last month", () => {
    expect(comparisonRanges("month-so-far", new Date(2026, 11, 22))).toEqual({
      current: { from: "2026-12-01", to: "2026-12-22" }, previous: { from: "2026-11-01", to: "2026-11-22" },
    });
  });
  it("stops at the end of a shorter month and crosses the year", () => {
    expect(comparisonRanges("month-so-far", new Date(2027, 2, 31)).previous).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(comparisonRanges("month-so-far", new Date(2027, 0, 5)).previous).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });
  it("compares whole months, also from the 31st", () => {
    expect(comparisonRanges("last-full-month", new Date(2027, 2, 31))).toEqual({
      current: { from: "2027-02-01", to: "2027-02-28" }, previous: { from: "2027-01-01", to: "2027-01-31" },
    });
  });
});

describe("changePct", () => {
  it("handles rises, falls, nothing before and a loss that shrinks", () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(80, 100)).toBe(-20);
    expect(changePct(50, 0)).toBeNull();
    expect(changePct(0, 0)).toBe(0);
    expect(changePct(-50, -100)).toBe(50);
  });
});
