import type { WarehouseRecord } from "@/services/warehouse.service";

export interface BranchStock {
  id: string;
  name: string;
  stores: WarehouseRecord[];
  kitchens: WarehouseRecord[];
}

/**
 * Settings → Warehouses flow: main warehouse(s), then each branch's store(s) and kitchen(s).
 * A branch row whose outlet is unknown is kept under "Unassigned", never dropped.
 */
export function buildWarehouseTree(list: WarehouseRecord[], outlets: { id: string; name: string }[]) {
  const branchRows = list.filter((w) => w.type !== "MAIN");
  const group = (id: string, name: string, rows: WarehouseRecord[]): BranchStock => ({
    id,
    name,
    stores: rows.filter((w) => w.type === "BRANCH"),
    kitchens: rows.filter((w) => w.type === "KITCHEN"),
  });
  const branches = outlets.map((o) => group(o.id, o.name, branchRows.filter((w) => w.outletId === o.id)));
  const orphans = branchRows.filter((w) => !outlets.some((o) => o.id === w.outletId));
  if (orphans.length) branches.push(group("", "Unassigned", orphans));
  return { mains: list.filter((w) => w.type === "MAIN"), branches };
}
