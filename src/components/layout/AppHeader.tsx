import { useState, useEffect } from "react";
import { useLocation, Link } from "react-router-dom";
import {
  ShoppingCart, ChefHat, FileText, Truck, BarChart3, User, Settings, LogOut, ChevronRight, Sun, Moon
} from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { canOpenPage } from "./navSections";
import { useTheme } from "@/hooks/use-theme";
import { AlertsBell } from "@/components/alerts/AlertsBell";

const quickActions = [
  { icon: ShoppingCart, label: "POS", url: "/pos" },
  { icon: Truck, label: "Orders", url: "/sales" },
  { icon: ChefHat, label: "Kitchen", url: "/kitchens" },
  { icon: BarChart3, label: "Monitor", url: "/order-status" },
];

// Multi-level breadcrumb config
const breadcrumbConfig: Record<string, { label: string; parent?: { label: string; url: string } }> = {
  "/": { label: "Dashboard" },
  "/warehouse-dashboard": { label: "Warehouse Management" },
  "/pos": { label: "Point of Sale" },
  "/kitchens": { label: "Kitchens" },
  "/waiter": { label: "Waiter Panel" },
  "/outlets": { label: "Outlets" },
  "/settings": { label: "General Settings", parent: { label: "Settings", url: "/settings" } },
  "/settings/website": { label: "Website Ordering", parent: { label: "Settings", url: "/settings" } },
  "/settings/crm": { label: "CRM Settings", parent: { label: "Settings", url: "/settings" } },
  "/items/ingredient-units": { label: "Ingredient Units", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/ingredient-categories": { label: "Ingredient Categories", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/ingredients": { label: "Ingredients", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/modifiers": { label: "Modifiers", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/menu-categories": { label: "Menu Categories", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/food-menu": { label: "Food Menu", parent: { label: "Items", url: "/items/food-menu" } },
  "/items/pre-made-food": { label: "Pre-Made Food", parent: { label: "Items", url: "/items/food-menu" } },
  "/production": { label: "Production" },
  "/stock": { label: "Overview", parent: { label: "Stock", url: "/stock" } },
  "/stock/low-stock": { label: "Low Stock Alerts", parent: { label: "Stock", url: "/stock" } },
  "/stock/count": { label: "Stock count", parent: { label: "Stock", url: "/stock" } },
  "/stock/adjustments": { label: "Wastage & damage", parent: { label: "Stock", url: "/stock" } },
  "/stock/stock-take": { label: "Stock Take", parent: { label: "Stock", url: "/stock" } },
  "/sales": { label: "Sales" },
  "/customers": { label: "Customers" },
  "/business-overview": { label: "Business overview" },
  "/crm": { label: "CRM" },
  "/feedback": { label: "Feedback" },
  "/rider-portal": { label: "Rider portal" },
  "/delivery": { label: "Delivery orders" },
  "/reservations": { label: "Reservations" },
  "/event-inquiries": { label: "Event bookings" },
  "/deals": { label: "Deals & combos" },
  "/table-layout": { label: "Tables" },
  "/shifts": { label: "Shifts" },
  "/purchases": { label: "Purchases" },
  "/suppliers": { label: "Suppliers" },
  "/expenses": { label: "Expenses" },
  "/transfers": { label: "Transfers" },
  "/users": { label: "Users & access" },
  "/employees": { label: "Staff records" },
  "/settings/website/content": { label: "Website content" },
  "/settings/website/posts": { label: "Blog posts" },
  "/payroll": { label: "Payroll" },
  "/demands": { label: "Demand lists" },
  "/purchase-requests": { label: "Purchase requests" },
  "/warehouses": { label: "Warehouses" },
  "/kitchen-stock": { label: "Kitchen Stock" },
  "/items/meal-types": { label: "Meal Types", parent: { label: "Items", url: "/items/food-menu" } },
  "/settings/tax": { label: "Tax", parent: { label: "Settings", url: "/settings" } },
  "/settings/wifi": { label: "Branch Wi-Fi", parent: { label: "Settings", url: "/settings" } },
  "/settings/warehouses": { label: "Warehouses", parent: { label: "Settings", url: "/settings" } },
  "/my-portal": { label: "My shift" },
  "/self-order": { label: "Self Order" },
  "/attendance": { label: "HR & attendance" },
  "/cancellation-requests": { label: "Cancellations" },
  "/cash-hub": { label: "Cash & shift closing" },
  "/profile": { label: "Profile" },
  "/order-status": { label: "Live orders" },
  "/customer-display": { label: "Customer Display" },
};

function getBreadcrumbs(pathname: string) {
  // Handle dynamic routes
  let config = breadcrumbConfig[pathname];
  
  // Check for food menu add/edit
  if (!config) {
    if (pathname.startsWith("/items/food-menu/add")) {
      config = { label: "Add New", parent: { label: "Items", url: "/items/food-menu" } };
      return [
        { label: "Home", url: "/" },
        { label: "Items", url: "/items/food-menu" },
        { label: "Food Menu", url: "/items/food-menu" },
        { label: "Add New" },
      ];
    }
    if (pathname.startsWith("/items/food-menu/edit/")) {
      return [
        { label: "Home", url: "/" },
        { label: "Items", url: "/items/food-menu" },
        { label: "Food Menu", url: "/items/food-menu" },
        { label: "Edit" },
      ];
    }
    if (pathname.startsWith("/customers/")) {
      return [
        { label: "Home", url: "/" },
        { label: "Customers", url: "/customers" },
        { label: "Detail" },
      ];
    }
    if (pathname === "/deals/add") {
      return [
        { label: "Home", url: "/" },
        { label: "Deals & combos", url: "/deals" },
        { label: "Add New" },
      ];
    }
    if (pathname.startsWith("/deals/view/")) {
      return [
        { label: "Home", url: "/" },
        { label: "Deals & combos", url: "/deals" },
        { label: "View" },
      ];
    }
    if (pathname.startsWith("/deals/edit/")) {
      return [
        { label: "Home", url: "/" },
        { label: "Deals & combos", url: "/deals" },
        { label: "Edit" },
      ];
    }
    // Fallback
    return [{ label: "Home", url: "/" }, { label: "Page" }];
  }

  const crumbs: { label: string; url?: string }[] = [{ label: "Home", url: "/" }];
  if (config.parent) {
    crumbs.push({ label: config.parent.label, url: config.parent.url });
  }
  crumbs.push({ label: config.label });
  return crumbs;
}

export function AppHeader() {
  const [time, setTime] = useState(new Date());
  const location = useLocation();
  const { user, logout, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const breadcrumbs = getBreadcrumbs(location.pathname);

  return (
    <header className="h-14 border-b border-border bg-card flex items-center justify-between px-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <SidebarTrigger className="text-muted-foreground hover:text-foreground shrink-0" />
        <div className="flex items-center gap-1 text-sm text-muted-foreground min-w-0 overflow-hidden">
          {breadcrumbs.map((crumb, i) => (
            <span key={i} className={i < breadcrumbs.length - 1 ? "hidden shrink-0 items-center gap-1 sm:flex" : "flex min-w-0 items-center gap-1"}>
              {i > 0 && <ChevronRight className="hidden h-3 w-3 shrink-0 sm:block" />}
              {crumb.url && i < breadcrumbs.length - 1 ? (
                <Link to={crumb.url} className="hover:text-primary whitespace-nowrap">{crumb.label}</Link>
              ) : (
                <span className="truncate font-medium text-foreground">{crumb.label}</span>
              )}
            </span>
          ))}
        </div>
      </div>

      <div className="hidden md:flex items-center gap-1">
        {quickActions.filter((a) => canOpenPage(a.url, hasPermission)).map((a) => (
          <Button key={a.label} variant="ghost" size="sm" asChild className="text-muted-foreground hover:text-primary h-8">
            <Link to={a.url}>
              <a.icon className="h-4 w-4" />
              <span className="text-xs hidden xl:inline">{a.label}</span>
            </Link>
          </Button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground hidden whitespace-nowrap xl:block font-medium tabular-nums">
          {time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </span>

        <AlertsBell />

        <Button aria-label="Switch theme" variant="ghost" size="icon" className="h-8 w-8" onClick={toggleTheme}>
          {theme === "dark" ? <Sun className="h-4 w-4 text-warning" /> : <Moon className="h-4 w-4 text-muted-foreground" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex items-center gap-2 h-8 px-2">
              <div className="h-7 w-7 rounded-full gradient-primary flex items-center justify-center text-primary-foreground text-xs font-semibold">
                {user?.name?.charAt(0) || "A"}
              </div>
              <div className="hidden lg:block text-left">
                <p className="text-xs font-medium leading-none">{user?.name || "Admin"}</p>
                <p className="text-[10px] text-muted-foreground">{user?.role || "Super Admin"}</p>
              </div>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem asChild>
              <Link to="/profile"><User className="h-4 w-4 mr-2" />Profile</Link>
            </DropdownMenuItem>
            {canOpenPage("/settings", hasPermission) && <DropdownMenuItem asChild>
              <Link to="/settings"><Settings className="h-4 w-4 mr-2" />Settings</Link>
            </DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive">
              <LogOut className="h-4 w-4 mr-2" />Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
