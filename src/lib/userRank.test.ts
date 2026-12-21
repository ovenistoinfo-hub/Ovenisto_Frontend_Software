import { describe, expect, it } from "vitest";
import { canManageRole } from "./userRank";

describe("canManageRole", () => {
  it("allows only roles below your own, except for a Super Admin", () => {
    expect(canManageRole("Super Admin", "Super Admin")).toBe(true);
    expect(canManageRole("Admin", "Manager")).toBe(true);
    expect(canManageRole("Admin", "Admin")).toBe(false);
    expect(canManageRole("Manager", "Cashier")).toBe(true);
    expect(canManageRole("Manager", "Manager")).toBe(false);
  });
});
