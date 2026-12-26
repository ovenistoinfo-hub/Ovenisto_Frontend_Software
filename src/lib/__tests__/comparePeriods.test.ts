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
  it("sets a day against the same weekday, and 7 days against the 7 before", () => {
    expect(comparisonRanges("today", new Date(2027, 0, 3))).toEqual({ current: { from: "2027-01-03", to: "2027-01-03" }, previous: { from: "2026-12-27", to: "2026-12-27" } });
    expect(comparisonRanges("last-7-days", new Date(2027, 0, 3))).toEqual({ current: { from: "2026-12-28", to: "2027-01-03" }, previous: { from: "2026-12-21", to: "2026-12-27" } });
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
