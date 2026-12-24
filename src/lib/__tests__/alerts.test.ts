import { describe, it, expect } from "vitest";
import { hasAlerts, keepCurrent, keysOf, newAlerts } from "../alerts";
import type { StaffAlert } from "@/services/alert.service";

const alert = (id: string, keys = [id]): StaffAlert => ({ id, kind: "low_stock", title: id, detail: "", at: null, keys, branch: null });

describe("alerts", () => {
  it("counts an alert as new until every row behind it is known", () => {
    const low = alert("low", ["flour", "oil"]);
    expect(newAlerts([low], new Set())).toEqual([low]);
    expect(newAlerts([low], new Set(["flour"]))).toEqual([low]);
    expect(newAlerts([low], keysOf([low]))).toEqual([]);
  });
  it("stays quiet when one of several is solved", () => {
    expect(newAlerts([alert("low", ["flour"])], new Set(["flour", "oil"]))).toEqual([]);
  });
  it("alerts again after an item was refilled", () => {
    const seen = keepCurrent(new Set(["flour", "oil"]), [alert("low", ["flour"])]);
    expect([...seen]).toEqual(["flour"]);
    expect(newAlerts([alert("low", ["flour", "oil"])], seen)).toHaveLength(1);
  });
  it("shows the bell only to roles that get alerts", () => {
    expect(["Admin", "Kitchen Manager"].every(hasAlerts)).toBe(true);
    expect(["Cashier", "Waiter", "Rider", undefined].some(hasAlerts)).toBe(false);
  });
});
