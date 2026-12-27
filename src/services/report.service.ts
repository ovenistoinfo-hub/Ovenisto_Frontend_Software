import { api } from './api';

export interface SalesReport {
  totalSales: number;
  totalOrders: number;
  completedOrders: number;
  avgOrderValue: number;
  trend: { date: string; revenue: number }[];
}

export interface PnlReport {
  revenue: number;
  cogs: number;
  expenses: number;
  netProfit: number;
  expenseByCategory: { name: string; value: number }[];
  expensesAreRestaurantWide: boolean;
}

export interface ItemsReport {
  topItems: { name: string; qty: number; revenue: number }[];
}

export interface StockReport {
  totalIngredients: number;
  lowStockItems: number;
  totalValue: number;
  stockByCategory: { name: string; value: number }[];
}

export interface SalesByChannelRow {
  sale: number;
  cost: number;
  profit: number;
  orders: number;
}

export interface SalesByChannelCombinedRow extends SalesByChannelRow {
  marginPct: number;
}

export interface SalesByChannelReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  channels: {
    dineIn: SalesByChannelRow;
    takeaway: SalesByChannelRow;
    delivery: SalesByChannelRow;
  };
  combined: SalesByChannelCombinedRow;
}

export interface SalesByCategoryRow {
  /** Food category name; the pseudo-name "Uncategorised" collects lines whose menu item
   *  has no category (or a deleted one). */
  name: string;
  sale: number;
  cost: number;
  profit: number;
  /** Distinct orders that had at least one line in this category (an order spanning 3
   *  categories counts once in each — so these do NOT sum to `combined.orders`). */
  orders: number;
  marginPct: number;
}

export interface StaffSalesRow {
  /** null for a historical order with no logged-in staff attribution — grouped under
   *  "Unassigned" by name instead; no id to drill down into Sales & Orders by. */
  staffId: string | null;
  name: string;
  orders: number;
  sale: number;
  cost: number;
  profit: number;
  marginPct: number;
  /** Which ordering surface(s) this staff member's orders came through in this window
   *  ("POS", "Waiter", "Self-Order", ...), joined with " / " if more than one. */
  source: string;
}

export interface SalesByStaffReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  /** Sorted by `sale` descending. */
  rows: StaffSalesRow[];
  combined: { sale: number; cost: number; profit: number; orders: number; marginPct: number };
}

export interface OutletSalesRow {
  /** null only for a legacy order with no outlet stamped — grouped under "No Outlet". */
  outletId: string | null;
  name: string;
  orders: number;
  sale: number;
  cost: number;
  profit: number;
  marginPct: number;
}

export interface SalesByOutletReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  /** Sorted by `sale` descending. */
  rows: OutletSalesRow[];
  combined: { sale: number; cost: number; profit: number; orders: number; marginPct: number };
}

export interface CancellationReasonRow {
  reason: string;
  count: number;
  refunded: number;
}

export interface CancellationStaffRow {
  id: string;
  name: string;
  count: number;
  penalty: number;
}

export interface CancellationRequestsReport {
  from: string;
  to: string;
  totalRequests: number;
  approved: number;
  rejected: number;
  pending: number;
  totalRefunded: number;
  totalPenalties: number;
  /** Approved requests only, sorted by count desc, top 8. */
  byReason: CancellationReasonRow[];
  /** Approved requests with a responsible staff member only, sorted by count desc, top 8. */
  byStaff: CancellationStaffRow[];
}

export interface SupplierSpendRow {
  /** '' only for legacy purchases with no supplier stamped — grouped under "No Supplier". */
  id: string;
  name: string;
  count: number;
  total: number;
  paid: number;
  due: number;
}

export interface PurchasesBySupplierReport {
  from: string | null;
  to: string | null;
  purchaseCount: number;
  supplierCount: number;
  totalAmount: number;
  totalPaid: number;
  totalDue: number;
  /** Every supplier with activity in range, sorted by total desc — not capped server-side. */
  rows: SupplierSpendRow[];
}

export interface ExpenseCategoryRow {
  name: string;
  amount: number;
  count: number;
}

export interface ExpenseTrendPoint {
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
}

export interface ExpensesBreakdownReport {
  from: string | null;
  to: string | null;
  totalAmount: number;
  totalCount: number;
  avgPerDay: number;
  /** Zero-filled against the fixed category list Expenses.tsx offers (Utilities/Rent/Salary/
   *  Maintenance/Marketing/Misc); "Uncategorized" only appears with real activity. Sorted by
   *  amount desc. */
  byCategory: ExpenseCategoryRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: ExpenseTrendPoint[];
}

export interface WasteReasonRow {
  name: string;
  amount: number;
  count: number;
}

export interface WasteTrendPoint {
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
}

export interface WasteBreakdownReport {
  from: string | null;
  to: string | null;
  totalAmount: number;
  totalCount: number;
  avgPerDay: number;
  /** Zero-filled against the fixed reason list StockAdjustments.tsx offers (Expired/Spoiled/
   *  Overcooked/Accidental/Damaged/Other); "Unspecified" and any dynamic reason (e.g. the
   *  auto-expiry system's "Expired (auto waste)") only appear with real activity. Sorted by
   *  amount desc. */
  byReason: WasteReasonRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: WasteTrendPoint[];
}

export interface AttendanceStaffRow {
  userId: string;
  name: string;
  role: string;
  present: number;
  late: number;
  halfday: number;
  absent: number;
  overtimeMinutes: number;
}

export interface AttendanceTrendPoint {
  /** YYYY-MM-DD. */
  date: string;
  present: number;
  late: number;
  halfday: number;
  absent: number;
}

export interface AttendanceAnalyticsReport {
  from: string;
  to: string;
  totalRecords: number;
  present: number;
  late: number;
  halfday: number;
  absent: number;
  /** % of records that are present/late/halfday (i.e. not absent). */
  attendanceRate: number;
  totalOvertimeMinutes: number;
  /** Not capped server-side, sorted by present+late desc. */
  byStaff: AttendanceStaffRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: AttendanceTrendPoint[];
}

export interface ReservationStatusRow {
  /** pending | confirmed | seated | completed | cancelled | noShow. */
  status: string;
  count: number;
  guests: number;
}

export interface ReservationTrendPoint {
  /** YYYY-MM-DD. */
  date: string;
  count: number;
}

export interface ReservationAnalyticsReport {
  from: string | null;
  to: string | null;
  totalReservations: number;
  totalGuests: number;
  cancelledCount: number;
  cancelRate: number;
  noShowCount: number;
  noShowRate: number;
  /** Zero-filled against all six stored status values. Sorted by count desc. */
  byStatus: ReservationStatusRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: ReservationTrendPoint[];
}

export interface DeliveryRiderRow {
  riderId: string;
  name: string;
  deliveries: number;
  /** Σ DeliveryAssignment.commissionEarned for this rider in range. */
  commission: number;
  avgMinutes: number;
}

export interface DeliveryTrendPoint {
  /** YYYY-MM-DD, PKT calendar day. */
  date: string;
  count: number;
}

export interface DeliveryPerformanceReport {
  from: string;
  to: string;
  totalDeliveries: number;
  totalCommission: number;
  avgDeliveryMinutes: number;
  /** Failed/returned deliveries in range — a headline count only, no rider/trend breakdown. */
  returnedCount: number;
  /** Not capped server-side, sorted by deliveries desc. */
  byRider: DeliveryRiderRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: DeliveryTrendPoint[];
}

export interface CashSettlementStaffRow {
  staffId: string;
  name: string;
  count: number;
  totalAmount: number;
  /** Σ CashSettlement.cashDifference (actual − expected) for this staff member — negative
   *  means a shortage, positive an overage. */
  totalDifference: number;
}

export interface CashSettlementTrendPoint {
  /** YYYY-MM-DD, PKT calendar day. */
  date: string;
  amount: number;
}

export interface CashSettlementTrendsReport {
  from: string;
  to: string;
  totalSettlements: number;
  totalAmount: number;
  /** Σ CashSettlement.cashDifference across all settlements in range. */
  totalDifference: number;
  /** Not capped server-side, sorted by totalAmount desc. */
  byStaff: CashSettlementStaffRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: CashSettlementTrendPoint[];
}

export interface CustomerAnalyticsTopRow {
  customerId: string | null;
  name: string;
  orders: number;
  spent: number;
  /** True when this customer's very first-ever order falls inside the requested range. */
  isNew: boolean;
}

export interface CustomerAnalyticsTrendPoint {
  /** YYYY-MM-DD, PKT calendar day. */
  date: string;
  newCustomers: number;
}

export interface CustomerAnalyticsReport {
  from: string;
  to: string;
  /** Distinct identifiable customers with at least one order in range. */
  totalCustomersActive: number;
  /** Active-in-range customers whose first-ever order also falls in range. */
  newCustomers: number;
  /** Active-in-range customers who already had an order before the range started. */
  returningCustomers: number;
  totalOrders: number;
  totalRevenue: number;
  avgOrderValue: number;
  /** returningCustomers / totalCustomersActive, rounded. */
  repeatRatePct: number;
  /** Top 10 by spend in range. */
  topCustomers: CustomerAnalyticsTopRow[];
  /** One point per calendar day in range, zero-filled so the trend chart has no gaps. */
  trend: CustomerAnalyticsTrendPoint[];
}

export interface PeakHourRow {
  /** 0-23, PKT wall-clock hour. */
  hour: number;
  orders: number;
  revenue: number;
}

export interface ChannelTrendPoint {
  /** YYYY-MM-DD, PKT calendar day. */
  date: string;
  dineIn: number;
  takeaway: number;
  delivery: number;
}

export interface DayOfWeekRow {
  /** Mon..Sun. */
  label: string;
  orderCount: number;
  avgSales: number;
}

export interface SalesTimingReport {
  from: string;
  to: string;
  /** 24 entries, zero-filled, all channels. */
  peakHours: PeakHourRow[];
  /** Mon..Sun, zero-filled, all channels. */
  dayOfWeek: DayOfWeekRow[];
  /** One point per calendar day in range, zero-filled. Dine In / Take Away / Delivery only
   *  (Online/Foodpanda/Walk-in excluded, matching getSalesByChannel's own scope). */
  byChannelTrend: ChannelTrendPoint[];
}

export interface SalesByCategoryReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  /** Sorted by `sale` descending. */
  categories: SalesByCategoryRow[];
  /** All categories combined = every completed + cash-approved order in range, ALL channels
   *  (unlike SalesByChannelReport.combined, which is only Dine In / Take Away / Delivery). */
  combined: SalesByCategoryRow;
}

export interface SalesByPaymentMethodRow {
  method: string;
  amount: number;
  /** Orders that contributed a positive amount to this method. A split-payment order counts
   *  toward every method it used, so these do NOT sum to `combined.orders`. */
  orders: number;
  sharePct: number;
}

export interface SalesByPaymentMethodReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  /** Sorted by `amount` descending. Amounts only — Cost/Profit is meaningless per method. */
  methods: SalesByPaymentMethodRow[];
  combined: {
    amount: number;
    /** Distinct completed + cash-approved orders in range (all channels). */
    orders: number;
    /** The "Cash" bucket. */
    cashAmount: number;
    /** Everything that isn't Cash (wallets, cards, on-account, bank…). */
    digitalAmount: number;
    cashSharePct: number;
  };
}

export interface TopItemRow {
  menuItemId: string;
  name: string;
  /** Units sold (all sizes/variants of this item merged). */
  qty: number;
  sale: number;
  cost: number;
  profit: number;
  marginPct: number;
}

export interface TopItemsReport {
  from: string;
  to: string;
  fromTime: string | null;
  toTime: string | null;
  /** Top 10 by profit, descending. */
  topItems: TopItemRow[];
  /** Bottom 10 by profit, ascending (loss-makers first). Overlaps topItems when totalItems ≤ 10. */
  bottomItems: TopItemRow[];
  /** Distinct menu items with at least one sale in the window. */
  totalItems: number;
}

export interface OverviewRow { key: string; name: string; qty: number; sale: number; sharePct: number; /** null: unknown, no recipe. */ profitPct: number | null }
/** `workhorse`: sells a lot, earns little. `puzzle`: the other way round. */
export type MenuGroup = "star" | "workhorse" | "puzzle" | "weak";
type OverviewFigures = Pick<NetProfitReport, "orders" | "revenue" | "cogs" | "grossProfit" | "foodLoss" | "stockMissing" | "cashShort" | "claims" | "losses" | "expenses" | "salaries" | "netProfit" | "grossMarginPct" | "netMarginPct">;

/** Business overview: all sales figures without GST. */
export interface OverviewReport {
  now: OverviewFigures;
  before: OverviewFigures;
  /** From the first to the last hour with a sale; the day starts at 6 AM. */
  hours: { hour: number; orders: number; sale: number }[];
  channels: OverviewRow[];
  categories: OverviewRow[];
  items: OverviewRow[];
  menu: { name: string; qty: number; plateProfit: number; group: MenuGroup }[];
  noRecipe: string[];
  stock: { value: number; low: number; out: number };
  waste: { name: string; value: number }[];
}

export interface BreakEven {
  from: string;
  to: string;
  days: number;
  /** Why there is no answer; null when there is one. */
  reason: "no-sales" | "no-costs" | "sold-at-a-loss" | null;
  /** Expenses (without packaging, delivery and customer claims) + salaries. */
  fixedCosts: number;
  /** Left of every 100 sold after food, losses, packaging and delivery. */
  keptPct: number;
  salesPerDay: number;
  ordersPerDay: number;
  neededSalesPerDay: number | null;
  neededOrdersPerDay: number | null;
}

export interface NetProfitReport {
  from: string;
  to: string;
  /** Completed + cashApproved orders behind the revenue. */
  orders: number;
  /** Σ Order.total (completed + cashApproved), GST included: what the Sales page shows. */
  grossSales: number;
  /** GST inside grossSales. */
  tax: number;
  /** grossSales − tax. */
  revenue: number;
  /** Recipe-ingredient cost of everything sold. */
  cogs: number;
  /** revenue − cogs. */
  grossProfit: number;
  /** Σ WasteRecord.cost — expired / damaged / wasted stock (Stock Adjustments–Waste page). */
  foodLoss: number;
  /** Σ Expense.amount without customer claims, which are in `losses` (Expenses page). */
  expenses: number;
  /** Stock counts: worth of what was missing. Negative when more was found. */
  stockMissing: number;
  /** Cash Hub: cash not handed over. Negative when more came in. */
  cashShort: number;
  /** Expenses recorded as "Customer claims". */
  claims: number;
  /** foodLoss + stockMissing + cashShort + claims. */
  losses: number;
  /** CONTEXT ONLY: sales are already recorded after the discount. */
  discounts: number;
  /** Paid on the Payroll page, on the day it was paid. */
  salaries: number;
  /** revenue − every cost above. The true bottom line. */
  netProfit: number;
  /** Σ Purchase.total for received purchases in range. CONTEXT ONLY — not subtracted; buying
   *  stock is inventory, it becomes a cost as it's sold (cogs) or wasted (foodLoss). */
  purchases: number;
  grossMarginPct: number;
  netMarginPct: number;
  /** Sorted by value desc, positive only. */
  expenseByCategory: { name: string; value: number }[];
  /** Sorted by value desc, positive only. */
  wasteByReason: { name: string; value: number }[];
  /** Sold dishes without a recipe: their food cost counts as 0. */
  noRecipe: string[];
  /** Only when asked for with `breakEven`. */
  breakEven: BreakEven | null;
}

export interface DealInsights {
  totalOrders: number;
  dealOrders: number;
  dealSales: number;
  totalSales: number;
  sharePct: number;
  dealAverage: number | null;
  otherAverage: number | null;
  upliftPct: number | null;
  newCustomers: number;
  returning: number;
  walkIns: number;
}

export interface DealPerformanceRow {
  dealId: string;
  name: string;
  /** DealType enum value (COMBO/OPTION_COMBO/PERCENTAGE/BUY_X_GET_Y/PROMO_CODE/MIN_SPEND), or a
   *  generic fallback label when the deal was deleted and its live type can no longer be read. */
  type: string;
  redemptions: number;
  revenue: number;
  /** null for order-level deals (Promo Code/Min Spend) — not tied to specific menu items. */
  cost: number | null;
  profit: number | null;
  marginPct: number | null;
  /** How much this deal actually took off. Line-item deals: summed OrderItem.discount.
   *  Promo Code/Min Spend: recomputed against each redeeming order's own subtotal (not read off
   *  Order.discount, which can also include a manual discount stacked on top). */
  discount: number;
}

export interface DealsPerformanceReport {
  from: string;
  to: string;
  rows: DealPerformanceRow[];
  totalRedemptions: number;
  totalRevenue: number;
  mostUsed: { name: string; redemptions: number } | null;
  activeDealsCount: number;
}

export interface ReportParams {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
  outletId?: string; // omit or 'all' for combined
}

function qs(params: ReportParams): string {
  const q = new URLSearchParams({ from: params.from, to: params.to });
  if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
  else q.set('outletId', 'all');
  return q.toString();
}

export interface DashboardReport {
  branchName: string;
  /** Resolved outlet scope this response was computed for; undefined = chain-wide (Super Admin "all"). */
  scope?: string;
  today: {
    totalSales: number; totalOrders: number;
    channels: { type: string; sales: number; orders: number }[];
    online: { sales: number; orders: number };
    offline: { sales: number; orders: number };
    liveStatus: { pending: number; preparing: number; ready: number };
  };
  month: {
    grossSale: number; discounts: number; revenue: number; expenses: number;
    foodLoss: number; netProfit: number;
    paymentBreakdown: { method: string; amount: number }[];
    growthOnlinePct: number; growthOfflinePct: number; overallGrowthPct: number;
  };
  daywiseSales: { label: string; sales: number }[];
  /** Still computed and returned by the API; deliberately never rendered on the Dashboard
   *  (that per-warehouse detail lives on WarehouseDashboard.tsx) — see the plan doc. */
  payable: number; receivable: number;
  topItems: { name: string; qty: number; revenue: number }[];
  topCustomers: { customerId: string | null; name: string; totalOrders: number; totalSpent: number }[];
  // --- Operational counts (Phase 4 renders these; the type is front-loaded here so this
  // file never needs touching again for that phase) ---
  tables: { occupied: number; available: number; [status: string]: number };
  lowStockCount: number;
  pendingPurchaseRequests: number;
  pendingDemands: number;
  attendanceToday: { present: number; late: number; absent: number };
  pendingLeaveRequests: number;
  reservationsToday: number;
  deliveryActive: number;
  /** Pending order-cancellation requests in scope (branch, or chain-wide for Super Admin). */
  pendingCancellations: number;
  cashHub: {
    totalUnsettled: number;
    staffCount: number;
    totalSettledToday: number;
    todayNetDifference: number;
    topStaff: { staffId: string; staffName: string; staffRole: string; totalExpected: number }[];
  };
  // --- Customer Intelligence (Phase 3) ---
  /** Order count/revenue by hour of day (0-23), current week. */
  peakHours: { hour: number; orders: number; revenue: number }[];
  /** One row per day × order type that had at least one order, current week (tidy/long format). */
  orderTypeTrend: { day: string; type: string; count: number; revenue: number }[];
  /** New vs returning identifiable customers per day, current week. A customer counts as
   *  "new" on the first day they appear within the week, "returning" on any later day. */
  customerActivity: { day: string; uniqueCustomers: number; newCustomers: number; returningCustomers: number }[];
  /** Average order value + order count per weekday, trailing 60 days. */
  dayOfWeekPerformance: { label: string; orderCount: number; avgSales: number }[];
}

export const reportService = {
  async getDashboard(params?: { outletId?: string }): Promise<DashboardReport> {
    const q = new URLSearchParams();
    q.set('outletId', params?.outletId && params.outletId !== 'all' ? params.outletId : 'all');
    const res = await api.get<{ success: boolean; data: DashboardReport }>(`/reports/dashboard?${q.toString()}`);
    return res.data;
  },
  async getSales(params: ReportParams): Promise<SalesReport> {
    const res = await api.get<{ success: boolean; data: SalesReport }>(`/reports/sales?${qs(params)}`);
    return res.data;
  },
  async getPnl(params: ReportParams): Promise<PnlReport> {
    const res = await api.get<{ success: boolean; data: PnlReport }>(`/reports/pnl?${qs(params)}`);
    return res.data;
  },
  async getItems(params: ReportParams): Promise<ItemsReport> {
    const res = await api.get<{ success: boolean; data: ItemsReport }>(`/reports/items?${qs(params)}`);
    return res.data;
  },
  async getStock(params: ReportParams): Promise<StockReport> {
    const res = await api.get<{ success: boolean; data: StockReport }>(`/reports/stock?${qs(params)}`);
    return res.data;
  },
  async getSalesByChannel(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<SalesByChannelReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: SalesByChannelReport }>(`/reports/sales-by-channel?${q.toString()}`);
    return res.data;
  },
  async getSalesByStaff(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<SalesByStaffReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: SalesByStaffReport }>(`/reports/sales-by-staff?${q.toString()}`);
    return res.data;
  },
  async getSalesByOutlet(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<SalesByOutletReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: SalesByOutletReport }>(`/reports/sales-by-outlet?${q.toString()}`);
    return res.data;
  },
  async getCancellationRequestsReport(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<CancellationRequestsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: CancellationRequestsReport }>(`/reports/cancellation-requests?${q.toString()}`);
    return res.data;
  },
  async getPurchasesBySupplier(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<PurchasesBySupplierReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: PurchasesBySupplierReport }>(`/reports/purchases-by-supplier?${q.toString()}`);
    return res.data;
  },
  async getExpensesBreakdown(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<ExpensesBreakdownReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: ExpensesBreakdownReport }>(`/reports/expenses-breakdown?${q.toString()}`);
    return res.data;
  },
  async getWasteBreakdown(params: {
    outletId?: string;
    from: string;
    to: string;
    /** StockAdjustments.tsx-only — keeps its own summary tiles in sync with its warehouse/reason
     *  dropdowns. The Dashboard section never sends either. */
    warehouseId?: string;
    reason?: string;
  }): Promise<WasteBreakdownReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.warehouseId) q.set('warehouseId', params.warehouseId);
    if (params.reason) q.set('reason', params.reason);
    const res = await api.get<{ success: boolean; data: WasteBreakdownReport }>(`/reports/waste-breakdown?${q.toString()}`);
    return res.data;
  },
  async getAttendanceAnalytics(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<AttendanceAnalyticsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: AttendanceAnalyticsReport }>(`/reports/attendance?${q.toString()}`);
    return res.data;
  },
  async getReservationAnalytics(params: {
    outletId?: string;
    from: string;
    to: string;
    /** Reservations.tsx-only — keeps its own analytics tiles in sync with its status dropdown.
     *  The Dashboard section never sends this. */
    status?: string;
  }): Promise<ReservationAnalyticsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.status) q.set('status', params.status);
    const res = await api.get<{ success: boolean; data: ReservationAnalyticsReport }>(`/reports/reservations?${q.toString()}`);
    return res.data;
  },
  async getDeliveryPerformance(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<DeliveryPerformanceReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: DeliveryPerformanceReport }>(`/reports/delivery?${q.toString()}`);
    return res.data;
  },
  async getCashSettlementTrends(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<CashSettlementTrendsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: CashSettlementTrendsReport }>(`/reports/cash-settlements?${q.toString()}`);
    return res.data;
  },
  async getCustomerAnalytics(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<CustomerAnalyticsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: CustomerAnalyticsReport }>(`/reports/customer-analytics?${q.toString()}`);
    return res.data;
  },
  async getSalesTiming(params: {
    outletId?: string;
    from: string;
    to: string;
  }): Promise<SalesTimingReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: SalesTimingReport }>(`/reports/sales-timing?${q.toString()}`);
    return res.data;
  },
  async getSalesByCategory(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<SalesByCategoryReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: SalesByCategoryReport }>(`/reports/sales-by-category?${q.toString()}`);
    return res.data;
  },
  async getSalesByPaymentMethod(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<SalesByPaymentMethodReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: SalesByPaymentMethodReport }>(`/reports/sales-by-payment-method?${q.toString()}`);
    return res.data;
  },
  async getTopItems(params: {
    outletId?: string;
    from: string;
    to: string;
    fromTime?: string;
    toTime?: string;
  }): Promise<TopItemsReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.fromTime) q.set('fromTime', params.fromTime);
    if (params.toTime) q.set('toTime', params.toTime);
    const res = await api.get<{ success: boolean; data: TopItemsReport }>(`/reports/top-items?${q.toString()}`);
    return res.data;
  },
  async getOverview(now: { from: string; to: string }, before: { from: string; to: string }): Promise<OverviewReport> {
    const q = new URLSearchParams({ from: now.from, to: now.to, beforeFrom: before.from, beforeTo: before.to });
    const res = await api.get<{ success: boolean; data: OverviewReport }>(`/reports/overview?${q.toString()}`);
    return res.data;
  },
  async getNetProfit(params: { outletId?: string; from: string; to: string; breakEven?: boolean }): Promise<NetProfitReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    if (params.breakEven) q.set('breakEven', '1');
    const res = await api.get<{ success: boolean; data: NetProfitReport }>(`/reports/net-profit?${q.toString()}`);
    return res.data;
  },

  async getDealInsights(params: { dealId: string; from: string; to: string }): Promise<DealInsights> {
    const q = new URLSearchParams({ ...params, outletId: 'all' });
    const res = await api.get<{ success: boolean; data: DealInsights }>(`/reports/deal-insights?${q.toString()}`);
    return res.data;
  },

  async getDealsPerformance(params: { outletId?: string; from: string; to: string }): Promise<DealsPerformanceReport> {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.outletId && params.outletId !== 'all') q.set('outletId', params.outletId);
    else q.set('outletId', 'all');
    const res = await api.get<{ success: boolean; data: DealsPerformanceReport }>(`/reports/deals-performance?${q.toString()}`);
    return res.data;
  },
};
