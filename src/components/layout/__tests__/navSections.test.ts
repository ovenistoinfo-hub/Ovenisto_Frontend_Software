import { describe, expect, it } from "vitest";
import { isNavActive, navSections, visibleNavSections } from "../navSections";

// Regrouping or renaming the menu must never change who can reach a page.
// Each row: url | every permission needed to see it (parent + child) | hidden from Super Admin.
const EXPECTED = [
  "/|dashboard",
  "/attendance|attendance",
  "/cancellation-requests|cancellation-requests",
  "/cash-hub|cash-hub",
  "/crm|crm",
  "/customer-display|customer-display",
  "/customers|customers",
  "/deals|sales",
  "/delivery|sales",
  "/demands|demands",
  "/employees|employees",
  "/event-inquiries|reservations",
  "/expenses|expenses",
  "/items/food-menu|items",
  "/items/food-menu/add|items",
  "/items/ingredient-categories|items",
  "/items/ingredient-units|items",
  "/items/ingredients|items",
  "/items/meal-types|items",
  "/items/menu-categories|items",
  "/items/modifiers|items",
  "/kitchen-stock|stock+kitchens",
  "/kitchens|kitchens",
  "/my-portal|my-portal",
  "/order-status|order-status",
  "/outlets|outlets",
  "/payroll|payroll",
  "/pos|pos",
  "/production|production",
  "/purchase-requests|purchase-requests",
  "/purchases|purchases",
  "/reservations|customers",
  "/rider-portal|rider-portal",
  "/sales|sales",
  "/self-order|self-order",
  "/settings/crm|settings|noSA",
  "/settings/warehouses|settings",
  "/settings/website|settings|noSA",
  "/settings/wifi|branch-network",
  "/settings|settings|noSA",
  "/stock/adjustments|stock",
  "/suppliers|suppliers",
  "/table-layout|table-layout",
  "/transfers|transfers",
  "/users|users",
  "/waiter|waiter",
  "/warehouse-dashboard|warehouse-dashboard",
  "/warehouses|stock+warehouses",
];

describe("side menu", () => {
  it("keeps every page behind the same permissions", () => {
    const rows = navSections.flatMap((s) =>
      s.items.flatMap((item) =>
        (item.children ?? [item]).map((leaf) => {
          const perms = [...new Set([item.module, leaf.module].filter(Boolean))].join("+");
          return `${leaf.url}|${perms}${item.hideForSuperAdmin ? "|noSA" : ""}`;
        }),
      ),
    );
    expect(rows.sort()).toEqual([...EXPECTED].sort());
  });

  it("drops empty folders and hides My shift from admins", () => {
    const waiter = visibleNavSections("Waiter", (m) => ["waiter", "my-portal"].includes(m));
    expect(waiter.map((s) => s.label)).toEqual(["Home", "Sell"]);
    const superAdmin = visibleNavSections("Super Admin", () => true);
    const urls = superAdmin.flatMap((s) => s.items.map((i) => i.url));
    expect(urls).not.toContain("/my-portal");
    expect(urls).not.toContain("/settings");
  });

  it("does not light up General settings on other settings pages", () => {
    expect(isNavActive("/settings/website", "/settings")).toBe(false);
    expect(isNavActive("/customers/1", "/customers")).toBe(true);
  });
});
