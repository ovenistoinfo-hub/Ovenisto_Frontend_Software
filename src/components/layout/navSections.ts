import { useState } from "react";
import {
  Home, BarChart3, ShoppingCart, ChefHat, UtensilsCrossed, Store, Settings, Globe, Pizza, Factory, Package,
  DollarSign, ShoppingBag, CreditCard, ArrowLeftRight, Users, Clock, Bike, CalendarCheck, HeartHandshake,
  LayoutGrid, Wifi, ClipboardCheck, ClipboardList, UserCircle, IdCard, Coins, Ban, Tag, PartyPopper, Trash2, MessageSquareHeart, Gauge, Landmark, type LucideIcon,
} from "lucide-react";

export interface NavChild { title: string; url: string; module?: string }
export interface NavItem {
  title: string;
  icon: LucideIcon;
  url?: string;
  module?: string;
  isNew?: boolean;
  hideForSuperAdmin?: boolean;
  children?: NavChild[];
}
export interface NavSection { label: string; items: NavItem[] }

// The client's "new side menu" (2026-12-21): one folder per job. Titles and grouping only;
// who sees a page is still decided by `module` (see __tests__/navSections.test.ts).
export const navSections: NavSection[] = [
  { label: "Home", items: [
    { title: "Dashboard", url: "/", icon: Home, module: "dashboard" },
    { title: "Business overview", url: "/business-overview", icon: Gauge, module: "reports", isNew: true },
    { title: "Warehouse overview", url: "/warehouse-dashboard", icon: Package, module: "warehouse-dashboard" },
    { title: "My shift", url: "/my-portal", icon: UserCircle, module: "my-portal" },
  ]},
  { label: "Sell", items: [
    { title: "POS", url: "/pos", icon: ShoppingCart, module: "pos" },
    { title: "Tables", url: "/table-layout", icon: LayoutGrid, module: "table-layout" },
    { title: "Waiter panel", url: "/waiter", icon: UtensilsCrossed, module: "waiter" },
    { title: "Live orders", url: "/order-status", icon: BarChart3, module: "order-status" },
    { title: "Cancellations", url: "/cancellation-requests", icon: Ban, module: "cancellation-requests" },
    { title: "Reservations", url: "/reservations", icon: CalendarCheck, module: "customers" },
    { title: "Event bookings", url: "/event-inquiries", icon: PartyPopper, module: "reservations" },
    { title: "Self order screen", url: "/self-order", icon: Pizza, module: "self-order" },
    { title: "Customer display", url: "/customer-display", icon: Globe, module: "customer-display" },
  ]},
  { label: "Kitchen", items: [
    { title: "Kitchen screen", url: "/kitchens", icon: ChefHat, module: "kitchens" },
    { title: "Production", url: "/production", icon: Factory, module: "production" },
  ]},
  { label: "Delivery", items: [
    { title: "Delivery orders", url: "/delivery", icon: Bike, module: "delivery" },
    { title: "Rider portal", url: "/rider-portal", icon: Bike, module: "rider-portal" },
  ]},
  { label: "Money", items: [
    { title: "Cash & shift closing", url: "/cash-hub", icon: Coins, module: "cash-hub" },
    { title: "Sales", url: "/sales", icon: DollarSign, module: "sales" },
    { title: "Expenses", url: "/expenses", icon: CreditCard, module: "expenses" },
    { title: "Payroll", url: "/payroll", icon: Coins, module: "payroll" },
  ]},
  { label: "Stock & buying", items: [
    { title: "Items", icon: Pizza, module: "items", children: [
      { title: "Ingredient Units", url: "/items/ingredient-units" },
      { title: "Ingredient Categories", url: "/items/ingredient-categories" },
      { title: "Ingredients", url: "/items/ingredients" },
      { title: "Modifiers", url: "/items/modifiers" },
      { title: "Menu Categories", url: "/items/menu-categories" },
      { title: "Meal Types", url: "/items/meal-types" },
      { title: "Food Menu", url: "/items/food-menu" },
      { title: "Add Food Item", url: "/items/food-menu/add" },
    ]},
    { title: "Stock", icon: Package, module: "stock", children: [
      { title: "Branch Stock", url: "/warehouses", module: "warehouses" },
      { title: "Kitchen Stock", url: "/kitchen-stock", module: "kitchens" },
    ]},
    { title: "Purchase requests", url: "/purchase-requests", icon: ClipboardList, module: "purchase-requests" },
    { title: "Purchases", url: "/purchases", icon: ShoppingBag, module: "purchases" },
    { title: "Suppliers", url: "/suppliers", icon: Store, module: "suppliers" },
    { title: "Transfers", url: "/transfers", icon: ArrowLeftRight, module: "transfers" },
    { title: "Demand lists", url: "/demands", icon: ClipboardList, module: "demands" },
    { title: "Stock count", url: "/stock/count", icon: ClipboardCheck, module: "stock" },
    { title: "Wastage & damage", url: "/stock/adjustments", icon: Trash2, module: "stock" },
  ]},
  { label: "Customers & marketing", items: [
    { title: "Customers", url: "/customers", icon: Users, module: "customers" },
    { title: "CRM", url: "/crm", icon: HeartHandshake, module: "crm", isNew: true },
    { title: "Feedback", url: "/feedback", icon: MessageSquareHeart, module: "crm", isNew: true },
    { title: "Deals & combos", url: "/deals", icon: Tag, module: "deals" },
  ]},
  { label: "Team", items: [
    { title: "Staff records", url: "/employees", icon: IdCard, module: "employees" },
    { title: "HR & attendance", url: "/attendance", icon: Clock, module: "attendance" },
    { title: "Users & access", url: "/users", icon: Users, module: "users" },
  ]},
  { label: "Settings & security", items: [
    { title: "General settings", url: "/settings", icon: Settings, module: "settings", hideForSuperAdmin: true },
    { title: "Outlets", url: "/outlets", icon: Store, module: "outlets" },
    { title: "Website ordering", url: "/settings/website", icon: Globe, module: "settings", hideForSuperAdmin: true },
    { title: "CRM settings", url: "/settings/crm", icon: HeartHandshake, module: "settings", hideForSuperAdmin: true },
    { title: "Warehouses", url: "/settings/warehouses", icon: Package, module: "settings" },
    { title: "Tax", url: "/settings/tax", icon: Landmark, module: "tax-authority" },
    { title: "Branch Wi-Fi", url: "/settings/wifi", icon: Wifi, module: "branch-network" },
  ]},
];

/** The folders and items this user may see. Empty folders are dropped. */
export function visibleNavSections(role: string | undefined, can: (module: string) => boolean): NavSection[] {
  const allowed = (i: { module?: string }) => !i.module || can(i.module);
  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (item.hideForSuperAdmin && role === "Super Admin") return false;
        if (item.url === "/my-portal" && (role === "Admin" || role === "Super Admin")) return false;
        if (item.children && !item.children.some(allowed)) return false;
        return allowed(item);
      }),
    }))
    .filter((section) => section.items.length > 0);
}

/** Whether the menu page behind `url` (query allowed) is open to this person. */
export function canOpenPage(url: string, can: (module: string) => boolean): boolean {
  const path = url.split("?")[0];
  const pages = navSections.flatMap((s) =>
    s.items.flatMap<{ url?: string; module?: string }>((i) => (i.children ? i.children.map((c) => ({ url: c.url, module: c.module ?? i.module })) : [i])));
  const page = pages.find((p) => p.url === path);
  return !page?.module || can(page.module);
}

/** "/" and "/settings" have sub-pages with their own menu items, so they match exactly. */
export function isNavActive(pathname: string, url?: string): boolean {
  if (!url) return false;
  if (url === "/" || url === "/settings") return pathname === url;
  return pathname.startsWith(url);
}

/**
 * Which folders are open. The one holding the current page starts open (all of them when there are only a
 * few), and a click is remembered until the menu unmounts.
 */
export function useNavFolders(sections: NavSection[], pathname: string) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (section: NavSection) =>
    toggled[section.label] ??
    (sections.length <= 3 ||
      section.items.some((i) => (i.children ?? [i]).some((leaf) => isNavActive(pathname, leaf.url))));
  const toggle = (section: NavSection) => setToggled((t) => ({ ...t, [section.label]: !isOpen(section) }));
  return { isOpen, toggle };
}
