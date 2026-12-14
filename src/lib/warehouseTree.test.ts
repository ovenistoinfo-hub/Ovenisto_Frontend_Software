import { describe, expect, it } from "vitest";
import { buildWarehouseTree } from "./warehouseTree";
import type { WarehouseRecord } from "@/services/warehouse.service";

const wh = (id: string, type: WarehouseRecord["type"], outletId: string | null) => ({ id, type, outletId }) as WarehouseRecord;

describe("buildWarehouseTree", () => {
  it("groups by branch and keeps rows with no known outlet", () => {
    const t = buildWarehouseTree(
      [wh("m", "MAIN", null), wh("s", "BRANCH", "a"), wh("k", "KITCHEN", "a"), wh("x", "KITCHEN", "gone")],
      [{ id: "a", name: "A" }, { id: "b", name: "B" }],
    );
    expect(t.mains.map((w) => w.id)).toEqual(["m"]);
    expect(t.branches.map((b) => [b.name, b.stores.length, b.kitchens.length])).toEqual([["A", 1, 1], ["B", 0, 0], ["Unassigned", 0, 1]]);
  });
});
