import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import { AuthProvider, useAuth, roleCan } from "@/contexts/AuthContext";
import { OutletProvider } from "@/contexts/OutletContext";
import { DataProvider } from "@/contexts/DataContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { OfflineSyncManager } from "@/components/offline/OfflineSyncManager";
import { OfflineIndicator } from "@/components/offline/OfflineIndicator";
import { WebsiteOrdersWatcher } from "@/components/website/WebsiteOrdersWatcher";
import { WebsiteReservationsWatcher } from "@/components/website/WebsiteReservationsWatcher";
import { AlertsWatcher } from "@/components/alerts/AlertsWatcher";
import { SettingsSync } from "@/components/settings/SettingsSync";
import { homeRoute } from "@/lib/homeRoute";
import { BranchNetworkGuard } from "@/components/network/BranchNetworkGuard";

// Login stays eager — it's the first screen, so we don't want to lazy-load it.
import Login from "./pages/Login";

// All other pages are code-split (React.lazy) so the initial bundle is small and
// each page's JS downloads only when its route is first visited.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const POS = lazy(() => import("./pages/POS"));
const Kitchens = lazy(() => import("./pages/Kitchens"));
const KitchenPanel = lazy(() => import("./pages/KitchenPanel"));
const WaiterPanel = lazy(() => import("./pages/WaiterPanel"));
const Outlets = lazy(() => import("./pages/Outlets"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const IngredientUnits = lazy(() => import("./pages/items/IngredientUnits"));
const IngredientCategories = lazy(() => import("./pages/items/IngredientCategories"));
const Ingredients = lazy(() => import("./pages/items/Ingredients"));
const Modifiers = lazy(() => import("./pages/items/Modifiers"));
const MenuCategories = lazy(() => import("./pages/items/MenuCategories"));
const FoodMenu = lazy(() => import("./pages/items/FoodMenu"));
const FoodMenuForm = lazy(() => import("./pages/items/FoodMenuForm"));
const MealTypes = lazy(() => import("./pages/items/MealTypes"));
const Warehouses = lazy(() => import("./pages/Warehouses"));
const KitchenStock = lazy(() => import("./pages/KitchenStock"));
const Production = lazy(() => import("./pages/Production"));
const StockAdjustments = lazy(() => import("./pages/stock/StockAdjustments"));
const StockCount = lazy(() => import("./pages/stock/StockCount"));
const Sales = lazy(() => import("./pages/Sales"));
const Customers = lazy(() => import("./pages/Customers"));
const CRM = lazy(() => import("./pages/CRM"));
const BusinessOverview = lazy(() => import("./pages/BusinessOverview"));
const Feedback = lazy(() => import("./pages/Feedback"));
const CustomerDetail = lazy(() => import("./pages/CustomerDetail"));
const Purchases = lazy(() => import("./pages/Purchases"));
const PurchaseRequests = lazy(() => import("./pages/PurchaseRequests"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Expenses = lazy(() => import("./pages/Expenses"));
const Transfers = lazy(() => import("./pages/Transfers"));
const Demands = lazy(() => import("./pages/Demands"));
const Users = lazy(() => import("./pages/Users"));
const Attendance = lazy(() => import("./pages/Attendance"));
const CancellationRequests = lazy(() => import("./pages/CancellationRequests"));
const Employees = lazy(() => import("./pages/Employees"));
const Payroll = lazy(() => import("./pages/Payroll"));
const Profile = lazy(() => import("./pages/Profile"));
const CustomerDisplay = lazy(() => import("./pages/CustomerDisplay"));
const OrderStatusBoard = lazy(() => import("./pages/OrderStatusBoard"));
const Deals = lazy(() => import("./pages/Deals"));
const DealForm = lazy(() => import("./pages/DealForm"));
const DealView = lazy(() => import("./pages/DealView"));
const NotFound = lazy(() => import("./pages/NotFound"));

// New pages
const SelfOrder = lazy(() => import("./pages/SelfOrder"));
const Delivery = lazy(() => import("./pages/Delivery"));
const Reservations = lazy(() => import("./pages/Reservations"));
const EventInquiries = lazy(() => import("./pages/EventInquiries"));
const TableLayout = lazy(() => import("./pages/TableLayout"));
const EmployeePortal = lazy(() => import("./pages/EmployeePortal"));
const RiderPortal = lazy(() => import("./pages/RiderPortal"));
const WarehouseDashboard = lazy(() => import("./pages/WarehouseDashboard"));
const CashHub = lazy(() => import("./pages/CashHub"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Serve cached data instantly on remount, revalidate in background.
      // This is what stops the blank "loading" flash on every navigation.
      staleTime: 60_000, // 1 min — repeat visits within this window are instant
      gcTime: 1000 * 60 * 60 * 24, // 24h — must be >= persister maxAge so cached
                                   // entries aren't GC'd before they can be persisted
      refetchOnWindowFocus: false, // don't refetch just because the tab regained focus
      retry: 1,
    },
  },
});

// Persist the react-query cache to localStorage so a PAGE REFRESH (F5) still paints
// instantly from the last-seen data, then revalidates in the background — instead of
// re-fetching everything from scratch. `buster` invalidates the whole persisted cache
// when bumped (e.g. after a breaking data-shape change).
const persister = createSyncStoragePersister({
  storage: window.localStorage,
  key: "ovenisto-rq-cache",
});

function ProtectedRoute({ children, module }: { children: React.ReactNode; module?: string }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (module && !(user && roleCan(user.role, module))) {
    // Redirect to the user's role-appropriate default page instead of "/"
    const defaultRoute = homeRoute(user?.role, user?.offNetwork);
    return <Navigate to={defaultRoute} replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const { isAuthenticated, user } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to={homeRoute(user?.role, user?.offNetwork)} replace /> : <Login />} />
      {/* Standalone routes (no AppLayout) */}
      <Route path="/" element={<ProtectedRoute module="dashboard"><Dashboard /></ProtectedRoute>} />
      <Route path="/dashboard" element={<Navigate to="/" replace />} />
      <Route path="/pos" element={<ProtectedRoute module="pos"><POS /></ProtectedRoute>} />
      <Route path="/kitchen-panel/:id" element={<ProtectedRoute module="kitchens"><KitchenPanel /></ProtectedRoute>} />
      <Route path="/customer-display" element={<ProtectedRoute module="customer-display"><CustomerDisplay /></ProtectedRoute>} />
      <Route path="/order-status" element={<ProtectedRoute module="order-status"><OrderStatusBoard /></ProtectedRoute>} />
      <Route path="/self-order" element={<SelfOrder />} />

      {/* AppLayout routes */}
      <Route path="/warehouse-dashboard" element={<ProtectedRoute module="warehouse-dashboard"><AppLayout><WarehouseDashboard /></AppLayout></ProtectedRoute>} />
      <Route path="/kitchens" element={<ProtectedRoute module="kitchens"><AppLayout><Kitchens /></AppLayout></ProtectedRoute>} />
      <Route path="/waiter" element={<ProtectedRoute module="waiter"><AppLayout><WaiterPanel /></AppLayout></ProtectedRoute>} />
      <Route path="/table-layout" element={<ProtectedRoute module="table-layout"><AppLayout><TableLayout /></AppLayout></ProtectedRoute>} />
      <Route path="/outlets" element={<ProtectedRoute module="outlets"><AppLayout><Outlets /></AppLayout></ProtectedRoute>} />
      <Route path="/warehouses" element={<ProtectedRoute module="warehouses"><AppLayout><Warehouses /></AppLayout></ProtectedRoute>} />
      <Route path="/kitchen-stock" element={<ProtectedRoute module="kitchens"><AppLayout><KitchenStock /></AppLayout></ProtectedRoute>} />
      <Route path="/settings" element={<ProtectedRoute module="settings"><AppLayout><SettingsPage /></AppLayout></ProtectedRoute>} />
      <Route path="/settings/*" element={<ProtectedRoute module="settings"><AppLayout><SettingsPage /></AppLayout></ProtectedRoute>} />
      <Route path="/items/ingredient-units" element={<ProtectedRoute module="items"><AppLayout><IngredientUnits /></AppLayout></ProtectedRoute>} />
      <Route path="/items/ingredient-categories" element={<ProtectedRoute module="items"><AppLayout><IngredientCategories /></AppLayout></ProtectedRoute>} />
      <Route path="/items/ingredients" element={<ProtectedRoute module="items"><AppLayout><Ingredients /></AppLayout></ProtectedRoute>} />
      <Route path="/items/modifiers" element={<ProtectedRoute module="items"><AppLayout><Modifiers /></AppLayout></ProtectedRoute>} />
      <Route path="/items/menu-categories" element={<ProtectedRoute module="items"><AppLayout><MenuCategories /></AppLayout></ProtectedRoute>} />
      <Route path="/items/meal-types" element={<ProtectedRoute module="items"><AppLayout><MealTypes /></AppLayout></ProtectedRoute>} />
      <Route path="/items/food-menu" element={<ProtectedRoute module="items"><AppLayout><FoodMenu /></AppLayout></ProtectedRoute>} />
      <Route path="/items/food-menu/add" element={<ProtectedRoute module="items"><AppLayout><FoodMenuForm /></AppLayout></ProtectedRoute>} />
      <Route path="/items/food-menu/edit/:id" element={<ProtectedRoute module="items"><AppLayout><FoodMenuForm /></AppLayout></ProtectedRoute>} />
      <Route path="/production" element={<ProtectedRoute module="production"><AppLayout><Production /></AppLayout></ProtectedRoute>} />
      <Route path="/stock/adjustments" element={<ProtectedRoute module="stock"><AppLayout><StockAdjustments /></AppLayout></ProtectedRoute>} />
      <Route path="/stock/count" element={<ProtectedRoute module="stock"><AppLayout><StockCount /></AppLayout></ProtectedRoute>} />
      <Route path="/sales" element={<ProtectedRoute module="sales"><AppLayout><Sales /></AppLayout></ProtectedRoute>} />
      <Route path="/customers" element={<ProtectedRoute module="customers"><AppLayout><Customers /></AppLayout></ProtectedRoute>} />
      <Route path="/crm" element={<ProtectedRoute module="crm"><AppLayout><CRM /></AppLayout></ProtectedRoute>} />
      <Route path="/business-overview" element={<ProtectedRoute module="reports"><AppLayout><BusinessOverview /></AppLayout></ProtectedRoute>} />
      <Route path="/feedback" element={<ProtectedRoute module="crm"><AppLayout><Feedback /></AppLayout></ProtectedRoute>} />
      <Route path="/customers/:id" element={<ProtectedRoute module="customers"><AppLayout><CustomerDetail /></AppLayout></ProtectedRoute>} />
      <Route path="/delivery" element={<ProtectedRoute module="delivery"><AppLayout><Delivery /></AppLayout></ProtectedRoute>} />
      <Route path="/deals" element={<ProtectedRoute module="deals"><AppLayout><Deals /></AppLayout></ProtectedRoute>} />
      <Route path="/deals/add" element={<ProtectedRoute module="deals"><AppLayout><DealForm /></AppLayout></ProtectedRoute>} />
      <Route path="/deals/view/:id" element={<ProtectedRoute module="deals"><AppLayout><DealView /></AppLayout></ProtectedRoute>} />
      <Route path="/deals/edit/:id" element={<ProtectedRoute module="deals"><AppLayout><DealForm /></AppLayout></ProtectedRoute>} />
      <Route path="/reservations" element={<ProtectedRoute module="customers"><AppLayout><Reservations /></AppLayout></ProtectedRoute>} />
      <Route path="/event-inquiries" element={<ProtectedRoute module="reservations"><AppLayout><EventInquiries /></AppLayout></ProtectedRoute>} />
      <Route path="/kitchen-posts" element={<Navigate to="/settings/website/posts" replace />} />
      <Route path="/purchase-requests" element={<ProtectedRoute module="purchase-requests"><AppLayout><PurchaseRequests /></AppLayout></ProtectedRoute>} />
      <Route path="/purchases" element={<ProtectedRoute module="purchases"><AppLayout><Purchases /></AppLayout></ProtectedRoute>} />
      <Route path="/suppliers" element={<ProtectedRoute module="suppliers"><AppLayout><Suppliers /></AppLayout></ProtectedRoute>} />
      <Route path="/expenses" element={<ProtectedRoute module="expenses"><AppLayout><Expenses /></AppLayout></ProtectedRoute>} />
      <Route path="/transfers" element={<ProtectedRoute module="transfers"><AppLayout><Transfers /></AppLayout></ProtectedRoute>} />
      <Route path="/demands" element={<ProtectedRoute module="demands"><AppLayout><Demands /></AppLayout></ProtectedRoute>} />
      <Route path="/users" element={<ProtectedRoute module="users"><AppLayout><Users /></AppLayout></ProtectedRoute>} />
      <Route path="/attendance" element={<ProtectedRoute module="attendance"><AppLayout><Attendance /></AppLayout></ProtectedRoute>} />
      <Route path="/cancellation-requests" element={<ProtectedRoute module="cancellation-requests"><AppLayout><CancellationRequests /></AppLayout></ProtectedRoute>} />
      {/* The Website Orders page is gone: website orders are approved on Order Monitor. Old links land there. */}
      <Route path="/website-orders" element={<Navigate to="/order-status?tab=website" replace />} />
      <Route path="/cash-hub" element={<ProtectedRoute module="cash-hub"><AppLayout><CashHub /></AppLayout></ProtectedRoute>} />
      <Route path="/employees" element={<ProtectedRoute module="employees"><AppLayout><Employees /></AppLayout></ProtectedRoute>} />
      <Route path="/payroll" element={<ProtectedRoute module="payroll"><AppLayout><Payroll /></AppLayout></ProtectedRoute>} />
      <Route path="/rider-portal" element={<ProtectedRoute module="rider-portal"><AppLayout><RiderPortal /></AppLayout></ProtectedRoute>} />
      <Route path="/my-portal" element={<ProtectedRoute module="my-portal"><AppLayout><EmployeePortal /></AppLayout></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><AppLayout><Profile /></AppLayout></ProtectedRoute>} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

const App = () => (
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={{
      persister,
      maxAge: 1000 * 60 * 60 * 24, // discard persisted cache older than 24h
      buster: "v2", // bumped 2026-09 — DashboardReport grew Phase 1/3's new fields (breaking shape)
    }}
  >
    <AuthProvider>
      <OutletProvider>
        <DataProvider>
          <TooltipProvider>
            <ErrorBoundary>
              <Toaster />
              <Sonner />
              {/* Non-visual (owns the offline order queue's sync triggers) + the visual "Offline
                  — N queued" pill. Mounted here, not inside AppHeader/AppLayout, so both render
                  on POS.tsx too — it's a standalone route with no AppHeader. */}
              <OfflineSyncManager />
              <OfflineIndicator />
              <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <WebsiteOrdersWatcher />
                <WebsiteReservationsWatcher />
                <AlertsWatcher />
                <SettingsSync />
                <BranchNetworkGuard />
                <Suspense fallback={<div className="flex h-screen items-center justify-center text-sm text-muted-foreground">Loading…</div>}>
                  <AppRoutes />
                </Suspense>
              </BrowserRouter>
            </ErrorBoundary>
          </TooltipProvider>
        </DataProvider>
      </OutletProvider>
    </AuthProvider>
  </PersistQueryClientProvider>
);

export default App;
