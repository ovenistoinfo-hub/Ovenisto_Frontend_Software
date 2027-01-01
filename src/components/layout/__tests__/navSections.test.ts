import { describe, expect, it } from "vitest";
import { canOpenPage, isNavActive, navSections, visibleNavSections } from "../navSections";
import { rolePermissions } from "@/contexts/AuthContext";
import { homeRoute } from "@/lib/homeRoute";

// Regrouping or renaming the menu must never change who can reach a page.
// Each row: url | every permission needed to see it (parent + child) | hidden from Super Admin.
const EXPECTED = [
  "/|dashboard",
  "/attendance|attendance",
  "/business-overview|reports",
  "/cancellation-requests|cancellation-requests",
  "/cash-hub|cash-hub",
  "/crm|crm",
  "/customer-display|customer-display",
  "/customers|customers",
  "/deals|deals",
  "/delivery|delivery",
  "/demands|demands",
  "/employees|employees",
  "/event-inquiries|reservations",
  "/expenses|expenses",
  "/feedback|crm",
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
  "/settings/tax|tax-authority",
  "/settings/wifi|branch-network",
  "/settings|settings|noSA",
  "/stock/count|stock", "/stock/adjustments|stock",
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

  it("gives each role the pages of its own work", () => {
    const pages = (role: string) => visibleNavSections(role, (m) => rolePermissions[role].includes(m)).flatMap((s) => s.items.map((i) => i.title));
    expect(pages("Cashier")).toEqual(["My shift", "POS", "Reservations", "Sales", "Customers"]);
    expect(pages("Delivery Manager")).toEqual(["My shift", "Live orders", "Delivery orders", "Cash & shift closing", "Sales"]);
    expect(pages("Accountant")).toEqual(["Dashboard", "Business overview", "My shift", "Sales", "Expenses", "Purchases", "Suppliers", "Transfers"]);
    expect(pages("Floor Manager")).not.toContain("Dashboard");
    expect(pages("Store Manager")).not.toContain("Staff records");
    expect(pages("Manager")).toEqual(expect.arrayContaining(["Dashboard", "Delivery orders", "Deals & combos", "Staff records"]));
  });

  it("lands every role on a page it can open (anything else would redirect in a loop)", () => {
    for (const [role, perms] of Object.entries(rolePermissions)) {
      expect(canOpenPage(homeRoute(role), (m) => perms.includes("*") || perms.includes(m)), role).toBe(true);
    }
  });

  it("does not light up General settings on other settings pages", () => {
    expect(isNavActive("/settings/website", "/settings")).toBe(false);
    expect(isNavActive("/customers/1", "/customers")).toBe(true);
  });
});
