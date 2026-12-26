import React, { useState, useMemo, useEffect, useCallback, useRef, Fragment } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { statusTone } from "@/lib/statusTone";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Plus, Minus, X, ShoppingCart, UtensilsCrossed, Clock, Users,
  Receipt, CircleDot, ChevronDown, ChevronUp, Bell, Check, Loader2, Trash2,
  Play, Power, Eye, CreditCard, Percent, CornerUpRight, Printer, ArrowLeft, Search,
  Coins, Wallet, Smartphone, BookOpen, User, UserCheck, History, Building2, Crown, Phone, MapPin, Calendar, Timer, DollarSign, CalendarCheck,
  AlertCircle, XCircle, CheckCircle2, Utensils, Info, Gift, Package, Layers, Tag, FileText
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { cashSettlementService } from "@/services/cashSettlement.service";
import { api } from "@/services/api";
import { useModuleEvents } from "@/hooks/use-module-events";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { useOrderEvents } from "@/hooks/use-order-events";
import { useTableEvents } from "@/hooks/use-table-events";
import { useReservationEvents } from "@/hooks/use-reservation-events";
import { useSelfMutationGuard } from "@/hooks/use-self-mutation-guard";
import { getSocket } from "@/lib/socket";
import { orderService, type OrderRecord, type OrderCouponPreview } from "@/services/order.service";
import { isOnline, useIsOnline } from "@/lib/connectivity";
import { loyaltyService, type RewardView } from "@/services/loyalty.service";
import { maxRedeemablePoints, rupeesForPoints } from "@/lib/loyalty";
import { menuService, type MenuItemRecord, type CategoryRecord, type ModifierRecord, type MenuItemVariant } from "@/services/menu.service";
import { tableService, type TableRecord } from "@/services/table.service";
import { reservationService, type Reservation } from "@/services/reservation.service";
import { customerService, type CustomerRecord } from "@/services/customer.service";
import { settingsService } from "@/services/settings.service";
import { dealService, type DealRecord, type DealOptionItemRecord } from "@/services/deal.service";
import { itemDealDiscount, itemDealLabel, isDealLive, isDealAvailableForChannel, dealChannelPrice, dealChannelPercent, allocateDealDiscount, dealBogoSides, dealBogoSideMode, dealBogoOptionGroups, capFreeUnitPrice, type DealOptionItemForBogo } from "@/lib/deals";
import { warehouseService, type WarehouseStockRecord } from "@/services/warehouse.service";
import { stockService, type ProductionStockRecord } from "@/services/stock.service";
import { calculateFoodAvailability, isFullyOutOfStock } from "@/utils/foodAvailability";
import { useMealTimes } from "@/hooks/useMealTimes";
import { isServedAt, servingLabel, pktMinuteNow, formatMealHours } from "@/lib/mealTime";
import { allocatePaymentToOrders, buildPaymentMethodString, hasOutstandingBalance, planTableAdvance, settlePaymentEntries, type PaymentSplit } from "@/lib/paymentSplit";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { OrderPlacedPrintModal, type PlacedOrderSlipData } from "@/components/pos/OrderPlacedPrintModal";
import { orderBelongsToCustomer } from "@/lib/customerOrders";

// ─── Types ─────────────────────────────────────────────────────────────────

interface CartItem {
  id: string;
  menuItemId?: string | null; // real DB id — needed for KDS category routing
  variantId?: string | null;  // variant DB id — sent to backend for proper linking
  cookingTime?: number;       // used by KDS countdown timer
  name: string;
  price: number;
  qty: number;
  variant?: string;
  modifiers?: string[];
  /** Backend uses these to deduct each add-on's ingredient stock (same shape POS sends). */
  modifierIds?: { modifierId: string; qty: number }[];
  /** Set once a line came off a Deal card rather than the plain menu — see
   *  POS.tsx's identical fields for the full contract (grouping, removal as
   *  one unit, and what deal.revalidate.ts re-derives server-side). */
  discount?: number;
  dealId?: string | null;
  dealName?: string | null;
  dealLineId?: string | null;
  dealGroupId?: string | null;
  dealRole?: "buy" | "get" | null;
  /** A free item bought with points: shown at Rs. 0. Only its id is sent; the server adds the line. */
  rewardId?: string;
  rewardPoints?: number;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Always use dine-in price; fall back to base price */
const dineInPrice  = (item: MenuItemRecord): number  => item.dineInPrice ?? item.price;
const variantDineInPrice = (v: MenuItemVariant): number => v.dineInPrice ?? v.price;
/** Dine In price for a menu item, or its variant when one applies — every
 *  deal calculation below goes through this since a WaiterPanel order is
 *  always Dine In. */
const menuItemPrice = (item: MenuItemRecord, variant?: MenuItemVariant | null): number =>
  variant ? variantDineInPrice(variant) : dineInPrice(item);

/** Resolve modifier selling price for a menu item */
const resolveModifierPrice = (mod: any, selectedVariantId?: string | null): number => {
  if (!mod) return 0;
  if (selectedVariantId && Array.isArray(mod.variantConfig) && mod.variantConfig.length > 0) {
    const vc = mod.variantConfig.find((c: any) => c.variantId === selectedVariantId);
    if (vc && vc.sellingPrice !== undefined && vc.sellingPrice !== null) {
      return Number(vc.sellingPrice);
    }
  }
  if (mod.sellingPrice !== undefined && mod.sellingPrice !== null) {
    return Number(mod.sellingPrice);
  }
  return Number(mod.price || 0);
};

/** Use item-specific modifiers only, matching POS behavior */
const resolveModifiers = (item: MenuItemRecord) => {
  return item.modifiers?.filter((m: any) => m.status === "active" || m.status === undefined || !m.status) || [];
};

const getPaymentIcon = (method: string) => {
  const m = method.toLowerCase();
  if (m.includes("cash")) return Coins;
  if (m.includes("jazz")) return Smartphone;
  if (m.includes("easy") || m.includes("paisa")) return Smartphone;
  if (m.includes("card") || m.includes("credit") || m.includes("debit") || m.includes("bank")) return CreditCard;
  if (m.includes("wallet")) return Wallet;
  return CreditCard;
};

// ─── Status config ─────────────────────────────────────────────────────────

const statusConfig = {
  available:        { card: "border-success/40 hover:border-success",             dot: "bg-success",     bg: "bg-success/8",     icon: "text-success",     label: "Available" },
  occupied:         { card: "border-primary/40 hover:border-accent",               dot: "bg-accent",       bg: "bg-accent/8",       icon: "text-primary",       label: "Occupied" },
  "bill-requested": { card: "border-destructive/40 hover:border-destructive",     dot: "bg-destructive", bg: "bg-destructive/8", icon: "text-destructive", label: "Bill Req." },
  reserved:         { card: "border-warning/40 hover:border-warning",             dot: "bg-warning",     bg: "bg-warning/8",     icon: "text-warning",     label: "Reserved" },
  maintenance:      { card: "border-muted hover:border-muted",                     dot: "bg-muted",       bg: "bg-muted/8",       icon: "text-muted",       label: "Maintenance" },
} as const;

const renderMiniChairs = (shape: string, capacity: number, chairBgClass: string) => {
  const chairs = [];
  const cap = capacity || 4;

  if (shape === "round") {
    for (let i = 0; i < cap; i++) {
      const angle = (i * 2 * Math.PI) / cap - Math.PI / 2;
      const x = Math.cos(angle) * 38; // 38px radius
      const y = Math.sin(angle) * 38;
      chairs.push(
        <div
          key={i}
          className={cn("absolute h-1.5 w-1.5 rounded-full border border-background/20 shadow-sm transition-all duration-300", chairBgClass)}
          style={{
            left: `calc(50% + ${x}px)`,
            top: `calc(50% + ${y}px)`,
            transform: "translate(-50%, -50%)",
          }}
        />
      );
    }
  } else if (shape === "rectangle") {
    const perimeter = 256;
    const segment = perimeter / cap;
    const offset = segment / 2;
    for (let i = 0; i < cap; i++) {
      const dist = (i * segment + offset) % perimeter;
      let x = 0;
      let y = 0;
      if (dist < 80) {
        x = -40 + dist;
        y = -24;
      } else if (dist < 128) {
        x = 40;
        y = -24 + (dist - 80);
      } else if (dist < 208) {
        x = 40 - (dist - 128);
        y = 24;
      } else {
        x = -40;
        y = 24 - (dist - 208);
      }
      chairs.push(
        <div
          key={i}
          className={cn("absolute h-1.5 w-1.5 rounded-sm border border-background/20 shadow-sm transition-all duration-300", chairBgClass)}
          style={{
            left: `calc(50% + ${x}px)`,
            top: `calc(50% + ${y}px)`,
            transform: "translate(-50%, -50%)",
          }}
        />
      );
    }
  } else {
    const perimeter = 224;
    const segment = perimeter / cap;
    const offset = segment / 2;
    for (let i = 0; i < cap; i++) {
      const dist = (i * segment + offset) % perimeter;
      let x = 0;
      let y = 0;
      if (dist < 56) {
        x = -28 + dist;
        y = -28;
      } else if (dist < 112) {
        x = 28;
        y = -28 + (dist - 56);
      } else if (dist < 168) {
        x = 28 - (dist - 112);
        y = 28;
      } else {
        x = -28;
        y = 28 - (dist - 168);
      }
      chairs.push(
        <div
          key={i}
          className={cn("absolute h-1.5 w-1.5 rounded-sm border border-background/20 shadow-sm transition-all duration-300", chairBgClass)}
          style={{
            left: `calc(50% + ${x}px)`,
            top: `calc(50% + ${y}px)`,
            transform: "translate(-50%, -50%)",
          }}
        />
      );
    }
  }
  return chairs;
};

type TableStatus = keyof typeof statusConfig;
const ACTIVE_STATUSES = ["pending", "preparing", "ready"];

// Mirrors POS.tsx's dealFormatBadge — promo_code/min_spend are excluded from
// sellableDeals below so they never need a badge here.
const dealFormatBadge: Record<Exclude<DealRecord["type"], "promo_code" | "min_spend">, { icon: typeof Package; label: string }> = {
  combo: { icon: Package, label: "Fixed Bundle" },
  option_combo: { icon: Layers, label: "Customizable" },
  percentage: { icon: Percent, label: "% Discount" },
  buy_x_get_y: { icon: Gift, label: "Buy X Get Y" },
};

// ─── Component ─────────────────────────────────────────────────────────────

const WaiterPanel = () => {
  const { settings, updateSettings, ingredients } = useData();
  const { user } = useAuth();
  const currency = settings.currency || "Rs.";
  const { markMine, isLikelyOwnEcho } = useSelfMutationGuard();

  // Cash Hub / Active balance for logged in waiter
  const [showMyCollectionDialog, setShowMyCollectionDialog] = useState(false);
  const { data: myActiveCash, refetch: refetchMyCash } = useQuery({
    queryKey: ["my-active-cash", user?.id],
    queryFn: async () => {
      if (user?.id) {
        api.clearCache(`/cash-settlements/staff/${user.id}/active`);
      }
      return cashSettlementService.getStaffActiveBalance(user!.id);
    },
    enabled: !!user?.id,
  });

  const refetchMyActiveCash = () => {
    if (user?.id) {
      api.clearCache(`/cash-settlements/staff/${user.id}/active`);
      refetchMyCash();
    }
  };

  useModuleEvents(["cashSettlement:created", "order:created", "order:updated", "table:updated"], refetchMyActiveCash);
  useOrderEvents(refetchMyActiveCash);
  // Two socket subscriptions already cover every event that can change this
  // waiter's uncleared-cash figure, so the timer is a pure fallback — 30s was
  // 120 requests an hour for a number that only moves when an order or a
  // settlement does.
  useVisiblePolling(refetchMyActiveCash, 300_000);

  // Dynamic ticking clock for live order countdown/wait timers
  const [clock, setClock] = useState(new Date());
  useEffect(() => {
    const interval = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  // ── Backend data ──
  const [tables,       setTables]       = useState<TableRecord[]>([]);
  const [orders,       setOrders]       = useState<OrderRecord[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [customers,    setCustomers]    = useState<CustomerRecord[]>([]);
  const [menuItems,    setMenuItems]    = useState<MenuItemRecord[]>([]);
  const [cats,         setCats]         = useState<CategoryRecord[]>([]);
  const [globalMods,   setGlobalMods]   = useState<ModifierRecord[]>([]);
  const [loading,      setLoading]      = useState(true);

  // ── Customer Association ──
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [tableCustomerMap, setTableCustomerMap] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem("ovenisto_table_customers");
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });
  const [showCustomerAddDialog, setShowCustomerAddDialog] = useState(false);
  const [showCustomerHistoryDialog, setShowCustomerHistoryDialog] = useState(false);

  // ── Reservations Dialogs ──
  const [showTodayReservationsDialog, setShowTodayReservationsDialog] = useState(false);

  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    customerType: "walk-in",
  });

  // ── Local UI state ──
  const [selectedReservationForSitting, setSelectedReservationForSitting] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "available" | "occupied" | "reservations">("all");
  const [floorFilter,  setFloorFilter]  = useState<string>("all");
  const [billReqSet,    setBillReqSet]    = useState<Set<number>>(new Set());
  const [acceptingId,   setAcceptingId]   = useState<string | null>(null);
  const [rejectingId,   setRejectingId]   = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [cartItems,       setCartItems]        = useState<CartItem[]>([]);
  const [menuCategory,    setMenuCategory]     = useState("All");
  // Meal times (Settings → Website → Meal times): a dish outside its meal's time can't be ordered.
  const mealTimes = useMealTimes();
  const [activeMeal, setActiveMeal] = useState<string | null>(null);

  // ── Live ingredient/production stock — mirrors POS.tsx's sourcing exactly
  // (same stock the backend's validateOrderStock checks at order creation),
  // so a dish disabled here is genuinely unmakeable, not just guessed at. ──
  const { data: kitchenWarehouses = [] } = useQuery({
    queryKey: ["kitchen-warehouses", user?.outletId],
    queryFn: () => warehouseService.getAll({ type: "KITCHEN", outletId: user?.outletId ?? undefined }),
    staleTime: 60000,
    enabled: !!user?.outletId,
  });
  const kitchenWarehouseId = kitchenWarehouses.length > 0 ? kitchenWarehouses[0].id : null;
  const { data: kitchenWarehouseStock = [] } = useQuery<WarehouseStockRecord[]>({
    queryKey: ["kitchen-warehouse-stock", kitchenWarehouseId],
    queryFn: () => warehouseService.getStock(kitchenWarehouseId!),
    staleTime: 30000,
    enabled: !!kitchenWarehouseId,
  });
  const ingredientStockMap = useMemo(() => {
    const map = new Map<string, number>();
    if (kitchenWarehouseStock.length > 0) {
      for (const ws of kitchenWarehouseStock) {
        if (ws?.ingredient?.id) map.set(ws.ingredient.id, Number(ws.currentStock ?? 0));
      }
    } else {
      for (const ing of ingredients || []) {
        if (ing?.id) map.set(ing.id, Number(ing.currentStock ?? 0));
      }
    }
    return map;
  }, [kitchenWarehouseStock, ingredients]);
  const { data: apiProductionStock = [] } = useQuery<ProductionStockRecord[]>({
    queryKey: ["production-stock"],
    queryFn: () => stockService.getProductionStock(),
    staleTime: 30000,
  });
  const productionStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of apiProductionStock) {
      if (item?.productionItemId) {
        map.set(item.productionItemId, (map.get(item.productionItemId) || 0) + Number(item.currentStock ?? 0));
      }
    }
    return map;
  }, [apiProductionStock]);

  // ── Deals — same real backend deals POS.tsx sells, always priced at Dine
  // In since every WaiterPanel order is a table order. Order Discount is
  // excluded: a Promo Code/Minimum Spend deal isn't something a waiter picks
  // from the menu grid. ──
  const { data: liveDeals = [] } = useQuery({
    queryKey: ["deals", "waiter"],
    queryFn: () => dealService.getDeals(),
    staleTime: 60_000,
  });
  const sellableDeals = useMemo(
    () =>
      liveDeals.filter(
        (d) => d.type !== "promo_code" && d.type !== "min_spend" && isDealLive(d).valid && isDealAvailableForChannel(d, "Dine In")
      ),
    [liveDeals]
  );
  const [showDealCustomize, setShowDealCustomize] = useState(false);
  const [customizingDeal, setCustomizingDeal] = useState<DealRecord | null>(null);
  const [customizingDealLineId, setCustomizingDealLineId] = useState<string | null>(null);
  const [dealGroupSelections, setDealGroupSelections] = useState<Record<string, string[]>>({});

  const customizeGroups = useMemo(() => {
    if (!customizingDeal) return [];
    if (customizingDeal.type === "option_combo") return customizingDeal.optionGroups;
    return [
      ...(dealBogoSideMode(customizingDeal, "BUY") === "customizable" ? dealBogoOptionGroups(customizingDeal, "BUY") : []),
      ...(dealBogoSideMode(customizingDeal, "GET") === "customizable" ? dealBogoOptionGroups(customizingDeal, "GET") : []),
    ];
  }, [customizingDeal]);

  const isDealChannelBlocked = (deal: DealRecord): boolean => !isDealAvailableForChannel(deal, "Dine In");
  const [showDealItemPicker, setShowDealItemPicker] = useState(false);
  const [pickingDeal, setPickingDeal] = useState<DealRecord | null>(null);
  const [pickedDealItemId, setPickedDealItemId] = useState("");
  const [pickedDealVariantId, setPickedDealVariantId] = useState<string | null>(null);
  const [pickedDealQty, setPickedDealQty] = useState(1);
  const [expandedItemId,    setExpandedItemId]    = useState<string | null>(null);
  const [selectedVariant,   setSelectedVariant]   = useState<{ id: string; name: string; price: number } | null>(null);
  const [selectedModifierQtys, setSelectedModifierQtys] = useState<Record<string, number>>({});
  const [placingOrder, setPlacingOrder] = useState(false);
  const [taxRate,       setTaxRate]       = useState<number>(settings.taxRate ?? 0);
  const [isOrderingMode, setIsOrderingMode] = useState(false);
  const [settlePaymentMethod, setSettlePaymentMethod] = useState("Cash");
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [targetMoveTableId, setTargetMoveTableId] = useState<string | null>(null);
  const [showOrdersDialog, setShowOrdersDialog] = useState(false);
  const [showBillDialog, setShowBillDialog] = useState(false);
  const [showPayBillDialog, setShowPayBillDialog] = useState(false);
  const [showOrderPlacedModal, setShowOrderPlacedModal] = useState(false);
  const [placedOrderSlip, setPlacedOrderSlip] = useState<PlacedOrderSlipData | null>(null);
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [waiterPaymentEntries, setWaiterPaymentEntries] = useState<{ id: string; method: string; amount: number }[]>([]);
  const [waiterGivenAmount, setWaiterGivenAmount] = useState<number>(0);
  const [splitMethod1, setSplitMethod1] = useState("Cash");
  const [splitMethod2, setSplitMethod2] = useState("Credit Card");
  const [splitAmount1, setSplitAmount1] = useState(0);
  const [splitAmount2, setSplitAmount2] = useState(0);
  const [startingSitting, setStartingSitting] = useState(false);
  const [endingSitting, setEndingSitting] = useState(false);
  const [showEndSittingConfirm, setShowEndSittingConfirm] = useState(false);
  // Self-order decline: replaces window.prompt — holds the order being declined + the typed reason
  const [rejectTarget, setRejectTarget] = useState<OrderRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [settlingBillingState, setSettlingBillingState] = useState(false);
  const [movingTable, setMovingTable] = useState(false);

  const [showGuestsDialog, setShowGuestsDialog] = useState(false);
  const [guestsCount, setGuestsCount] = useState(4);
  const [guestsActionType, setGuestsActionType] = useState<"start-sitting" | "place-order" | null>(null);
  const [isSubmittingGuestsCount, setIsSubmittingGuestsCount] = useState(false);

  // ── Load data ──

  const loadOrders = useCallback(async () => {
    try {
      const res = await orderService.getOrders({ limit: 200 });
      setOrders(res.data);
    } catch { /* silent polling */ }
  }, []);

  const loadTables = useCallback(async () => {
    try {
      const data = await tableService.getTables();
      setTables(data);
    } catch { /* silent polling */ }
  }, []);

  const getEffectiveStatus = (r: { date: string; time: string; status: string; orderId?: string | null }) => {
    if (r.status === "completed") return "completed";
    if (r.orderId && orders.some(o => o.id === r.orderId && o.status === "completed")) return "completed";
    if (r.status === "seated" || r.orderId) return "seated";
    if (r.status === "cancelled" || r.status === "noShow") return r.status;
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    if (r.date < todayStr || (r.date === todayStr && currentHHMM >= r.time)) {
      return "not_arrived";
    }
    return r.status;
  };

  const handleCancelReservation = async (id: string) => {
    try {
      markMine();
      await reservationService.update(id, { status: "cancelled" });
      toast.success("Reservation cancelled");
      loadReservations();
    } catch {
      toast.error("Failed to cancel reservation");
    }
  };

  const loadReservations = useCallback(async () => {
    try {
      const pkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
      const todayStr = pkt.toISOString().split("T")[0];
      const data = await reservationService.getAll({ date: todayStr });
      setReservations(data.filter(r => r.date === todayStr && (!r.orderType || r.orderType === "Dine In") && r.bookingType !== "future_order"));
    } catch { /* silent polling */ }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await customerService.getCustomers({ limit: 500 });
      setCustomers(res.data);
    } catch { /* silent polling */ }
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const pkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
        const todayStr = pkt.toISOString().split("T")[0];
        const [tableData, itemData, catData, modData, apiSettings, resData, custRes] = await Promise.all([
          tableService.getTables(),
          menuService.getMenuItems({ available: true, limit: 200 }),
          menuService.getCategories("active"),
          menuService.getModifiers(),
          settingsService.getSettings(),
          reservationService.getAll({ date: todayStr }).then(data => data.filter(r => (!r.orderType || r.orderType === "Dine In") && r.bookingType !== "future_order")).catch(() => []),
          customerService.getCustomers({ limit: 500 }).catch(() => ({ data: [] })),
        ]);
        setTables(tableData);
        setMenuItems(itemData);
        setCats(catData);
        setGlobalMods(modData.filter((m) => m.status === "active"));
        setTaxRate(Number(apiSettings.taxRate) ?? 0);
        setReservations(resData);
        setCustomers(custRes.data);
        updateSettings({
          restaurantName: apiSettings.restaurantName || "",
          phone: apiSettings.phone || "",
          email: apiSettings.email || "",
          currency: apiSettings.currency || "Rs.",
          taxName: apiSettings.taxName || "GST",
          taxRate: Number(apiSettings.taxRate ?? 16),
          address: apiSettings.address || "",
          receiptHeader: apiSettings.receiptHeader || "",
          tableManagement: apiSettings.tableManagement,
          onlineOrders: apiSettings.onlineOrders,
          paymentMethods: apiSettings.paymentMethods,
        });
      } catch {
        toast.error("Failed to load data");
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [loadOrders]);

  // Orders and Tables refresh on real-time push, plus a 60s visibility-gated safety poll so a
  // waiter's tablet stops querying when backgrounded (lets the Neon compute idle).
  useOrderEvents(useCallback(() => {
    loadOrders();
    // A self-order can silently create a brand-new Customer row; refresh the
    // local cache too so the Customer Association fallback below isn't stuck
    // matching against a stale array that never contained the new customer.
    loadCustomers();
  }, [loadOrders, loadCustomers]));
  useTableEvents(loadTables);
  useReservationEvents(loadReservations);
  // Four independent 60s polls meant a waiter's tablet fired ~240 requests an
  // hour on top of the sockets above, which already push every one of these
  // changes the moment it happens. Stretched to 3 minutes: still a real
  // self-heal if a socket message is ever dropped, at a third of the load.
  useVisiblePolling(loadOrders, 180_000);
  useVisiblePolling(loadTables, 180_000);
  useVisiblePolling(loadReservations, 180_000);
  // Customers has no socket at all, but it barely changes and every path that
  // does create one (a self-order signup) already refreshes it via
  // useOrderEvents above — so this one can be slower still.
  useVisiblePolling(loadCustomers, 600_000);

  // Friendly toast for changes pushed from elsewhere (another waiter, POS, kitchen) —
  // suppressed for a few seconds after this client's own writes (see markMine() calls above)
  // so it doesn't double up with the specific success toast that action already shows. Order
  // events aren't outlet-room-scoped server-side (unlike table/reservation), so they're also
  // filtered to this outlet here.
  useEffect(() => {
    const socket = getSocket();
    const onOrderCreated = (payload: OrderRecord) => {
      if (isLikelyOwnEcho()) return;
      if (payload.outletId && payload.outletId !== user?.outletId) return;
      toast.info(`New order — Table ${payload.tableNumber ?? "—"} (#${payload.orderNumber})`);
    };
    const onOrderUpdated = (payload: OrderRecord) => {
      if (isLikelyOwnEcho()) return;
      if (payload.outletId && payload.outletId !== user?.outletId) return;
      if (payload.status === "cancelled") {
        toast.error(`Order #${payload.orderNumber} was cancelled`);
      }
    };
    const onTableUpdated = (payload: TableRecord) => {
      if (isLikelyOwnEcho()) return;
      toast.info(`Table ${payload.number} is now ${payload.status}`);
    };
    const onReservationCreated = (payload: Reservation) => {
      if (isLikelyOwnEcho()) return;
      toast.info(`New reservation: ${payload.customerName} — ${payload.date} at ${payload.time}`);
    };
    const onReservationUpdated = (payload: Reservation) => {
      if (isLikelyOwnEcho()) return;
      toast.info(`Reservation for ${payload.customerName} updated — now ${payload.status}`);
    };
    const onCallWaiter = (payload: { tableId?: string; tableNumber?: string; outletId?: string }) => {
      if (payload.outletId && payload.outletId !== user?.outletId) return;
      toast.warning(`Customer at Table ${payload.tableNumber ?? "—"} is requesting a waiter!`, {
        duration: 10000,
      });
    };
    socket.on("order:created", onOrderCreated);
    socket.on("order:updated", onOrderUpdated);
    socket.on("table:updated", onTableUpdated);
    socket.on("reservation:created", onReservationCreated);
    socket.on("reservation:updated", onReservationUpdated);
    socket.on("call-waiter", onCallWaiter);
    return () => {
      socket.off("order:created", onOrderCreated);
      socket.off("order:updated", onOrderUpdated);
      socket.off("table:updated", onTableUpdated);
      socket.off("reservation:created", onReservationCreated);
      socket.off("reservation:updated", onReservationUpdated);
      socket.off("call-waiter", onCallWaiter);
    };
  }, [isLikelyOwnEcho, user?.outletId]);

  // ── Derived ──

  const getGuestsCount = (t: TableRecord) => {
    if (!t?.currentOrderId) return t?.capacity || 0;
    const parts = t.currentOrderId.split(":");
    return parts[1] && !isNaN(Number(parts[1])) ? Number(parts[1]) : (t.capacity || 0);
  };

  // It used to also call an order with an advance "unpaid" unless `o.paymentStatus === "fully_paid"` —
  // a field orders don't have, so a booking's order stayed unpaid even after Pay Bill.
  const isOrderUnpaid = (o: any) => hasOutstandingBalance(o);

  const getTableOrders = (tableNum: number) => {
    const t = tables.find((tbl) => Number(tbl.number) === tableNum);
    const isOccupied = t ? (t.status === "occupied" || t.status === "bill-requested") : false;
    const sessionStartStr = t?.currentOrderId;
    const sessionStart = sessionStartStr ? Number(sessionStartStr.split(":")[0]) : NaN;

    return orders.filter((o) => {
      if (Number(o.tableNumber) !== Number(tableNum)) return false;
      if (ACTIVE_STATUSES.includes(o.status)) return true;

      if (isOccupied && o.status === "completed") {
        const orderTime = new Date(o.createdAt).getTime();
        const ageMs = Date.now() - orderTime;
        if (!isNaN(sessionStart)) {
          return orderTime >= sessionStart - 60000 && ageMs < 12 * 60 * 60 * 1000;
        } else {
          return ageMs < 4 * 60 * 60 * 1000;
        }
      }
      return false;
    });
  };

  const getTableStatus = (tableNum: number): TableStatus => {
    const tableOrders = getTableOrders(tableNum);
    const activeKitchenOrders = tableOrders.filter((o) => ACTIVE_STATUSES.includes(o.status));
    const t = tables.find((tbl) => Number(tbl.number) === tableNum);

    if (activeKitchenOrders.length > 0) {
      return "occupied";
    }

    if (tableOrders.length > 0 || (t && t.status === "occupied")) {
      return "occupied";
    }

    if (t) {
      if (t.status === "reserved") return "reserved";
      if (t.status === "maintenance") return "maintenance";
    }
    return "available";
  };

  const pendingSelfOrders = orders.filter(
    (o) => o.type === "Self Order" && o.status === "pending" && !o.acceptedById
  );

  const selectedTable    = tables.find((t) => t.id === selectedTableId) ?? null;
  const selectedTableNum = selectedTable ? Number(selectedTable.number) : null;
  const tableStatus: TableStatus = selectedTable ? getTableStatus(Number(selectedTable.number)) : "available";
  const activeTableOrders = selectedTableNum !== null ? getTableOrders(selectedTableNum) : [];
  // What came off this table's bill, and the deal that took it off. Without
  // surfacing this, every bill panel here reads Subtotal + Tax ≠ Grand Total
  // the moment an order carries an order-level discount.
  const activeTableDiscount = activeTableOrders.reduce((s, o) => s + Number(o.discount || 0), 0);
  const activeTableDealName = activeTableOrders.find((o) => o.appliedDealName)?.appliedDealName ?? null;

  const unpaidOrders = activeTableOrders.filter(isOrderUnpaid);
  const hasUnpaid = unpaidOrders.length > 0;
  const isSessionPaid = activeTableOrders.length > 0 && !hasUnpaid;

  const hasPendingCancellationOnTable = activeTableOrders.some((o) => o.hasPendingCancellationRequest);
  const canPayBill = hasUnpaid && !hasPendingCancellationOnTable;

  const hasSelectedTableFoodReady = selectedTableNum !== null && activeTableOrders.length > 0 && activeTableOrders.some(
    (o) => o.status === "ready" || o.kitchenStatus === "ready" || (o.items && o.items.some((i: any) => i.status === "ready" || i.kitchenStatus === "ready"))
  );

  const confirmedReservations = useMemo(() => {
    const pkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const todayStr = pkt.toISOString().split("T")[0];
    return reservations.filter(r => {
      if (r.date !== todayStr) return false;
      if (r.status === "pending" || r.status === "cancelled" || r.status === "noShow" || r.status === "completed") return false;
      if (getEffectiveStatus(r) === "completed") return false;
      if (r.orderType && r.orderType !== "Dine In") return false;
      if (r.bookingType === "future_order") return false;
      return true;
    });
  }, [reservations, orders]);

  const reservedTableNums = useMemo(() => {
    const set = new Set<number>();
    for (const r of confirmedReservations) {
      if (r.status === "confirmed" && r.tableNumber && !isNaN(Number(r.tableNumber))) {
        set.add(Number(r.tableNumber));
      }
    }
    return set;
  }, [confirmedReservations]);

  const todayReservationsCount = useMemo(() => {
    return confirmedReservations.length;
  }, [confirmedReservations]);

  const stats = {
    available: tables.filter((t) => getTableStatus(Number(t.number)) === "available").length,
    occupied:  tables.filter((t) => getTableStatus(Number(t.number)) === "occupied").length,
  };

  const totalFloorCapacity = useMemo(() => {
    return tables.reduce((sum, t) => sum + Number(t.capacity || 0), 0);
  }, [tables]);

  const totalOccupiedPax = useMemo(() => {
    return tables
      .filter((t) => getTableStatus(Number(t.number)) === "occupied" || getTableStatus(Number(t.number)) === "bill-requested")
      .reduce((sum, t) => sum + getGuestsCount(t), 0);
  }, [tables, orders]);

  const floorsList = useMemo(() => {
    return Array.from(new Set(tables.map((t) => t.floor || "Main Hall").filter(Boolean)));
  }, [tables]);

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const tNum = Number(t.number);
      const st = getTableStatus(tNum);
      const fl = t.floor || "Main Hall";
      if (floorFilter !== "all" && fl !== floorFilter) return false;
      if (statusFilter === "available") return st === "available";
      if (statusFilter === "occupied") return st === "occupied";
      if (statusFilter === "reservations") return reservedTableNums.has(tNum) || t.status === "reserved";
      return true;
    });
  }, [tables, statusFilter, floorFilter, reservedTableNums, orders]);

  const categoryNames = ["All", ...cats.map((c) => c.name)];
  const filteredMenu   = menuItems.filter(
    (i) => (menuCategory === "All" || i.category?.name === menuCategory) && (!activeMeal || i.mealTypeIds?.includes(activeMeal))
  );
  // Meal chips: only meal types some dish is tagged with, in serving order (all-day ones last).
  const mealChips = mealTimes
    .filter((m) => menuItems.some((i) => i.mealTypeIds?.includes(m.id)))
    .sort((a, b) => (a.hours?.open ?? "99").localeCompare(b.hours?.open ?? "99"));
  const cartTotal = cartItems.reduce((s, i) => s + i.price * i.qty - (i.discount || 0), 0);

  // Order-level deal (Promo Code / Minimum Spend). createOrder resolves one of
  // these server-side on every order whether the waiter asks for it or not, so
  // the cart has to preview it — otherwise the waiter quotes one figure and
  // the order is saved at another. Mirrors POS.tsx's identical block; the
  // basis is the raw cart total, matching what createOrder feeds
  // resolveOrderDiscount. Always Dine In — every WaiterPanel order is.
  const [dealPreview, setDealPreview] = useState<OrderCouponPreview | null>(null);
  const dealDiscount = dealPreview?.amount ?? 0;
  // Skipped entirely once the cart already has a line-item deal (Combo/Option Combo/%Discount/
  // Buy X Get Y) in it: createOrder now refuses to stack a Min Spend/Promo Code discount on top
  // of one (single-discount-per-order rule), so previewing one here would show a total that's
  // lower than what actually gets charged at checkout. Mirrors POS.tsx's identical guard.
  useEffect(() => {
    // A free reward is the order's one discount too, so the server adds no Minimum Spend deal beside it.
    const hasLineDeal = cartItems.some((c) => !!c.dealId || !!c.rewardId);
    // Also skipped while offline — a real round trip (the discount rule lives server-side), so
    // it would just fail-and-swallow to null anyway. Mirrors POS.tsx's identical guard.
    if (cartTotal <= 0 || hasLineDeal || !isOnline()) { setDealPreview(null); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      orderService
        .validateCoupon({
          subtotal: cartTotal, orderType: "Dine In", customerId: selectedCustomerId || undefined,
          items: cartItems.map((c) => ({ menuItemId: c.menuItemId, amount: c.price * c.qty - (c.discount || 0) })),
        })
        .then((res) => { if (!cancelled) setDealPreview(res); })
        .catch(() => { if (!cancelled) setDealPreview(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [cartTotal, cartItems, selectedCustomerId]);
  const dealPreviewUnavailableOffline = !useIsOnline() && cartTotal > 0 && !cartItems.some((c) => !!c.dealId);

  // Loyalty points: one more discount on the food, spent when the order is placed. Needs a known customer,
  // no line deal in the cart (one discount per order) and the server (never queued offline). The server re-checks.
  const [redeemPoints, setRedeemPoints] = useState(0);
  const cartHasLineDeal = cartItems.some((c) => !!c.dealId);
  const { data: loyalty } = useQuery({
    queryKey: ["loyalty-customer", selectedCustomerId],
    queryFn: () => loyaltyService.getCustomer(selectedCustomerId),
    enabled: !!selectedCustomerId && isOnline(),
    staleTime: 0,
    retry: false,
  });
  const rewardLine = cartItems.find((c) => c.rewardId);
  const pointsEligible = !!loyalty?.enabled && !cartHasLineDeal && !rewardLine && isOnline();
  const maxPoints = pointsEligible && loyalty
    ? maxRedeemablePoints(loyalty.availablePoints, Math.max(0, cartTotal - dealDiscount), loyalty)
    : 0;
  const usedPoints = pointsEligible ? Math.min(redeemPoints, maxPoints) : 0;
  const pointsDiscount = loyalty && usedPoints > 0 ? rupeesForPoints(usedPoints, loyalty.redeemRupeesPer100) : 0;
  useEffect(() => { setRedeemPoints(0); }, [selectedCustomerId, cartItems.length === 0]);
  // A reward belongs to the customer it was added for, and is the order's only discount. Same rule as POS.
  const rewardFor = useRef("");
  useEffect(() => {
    if (!rewardLine) return;
    const reason = rewardFor.current !== selectedCustomerId ? "the customer changed" : cartHasLineDeal ? "only one discount fits an order" : null;
    if (!reason) return;
    setCartItems((prev) => prev.filter((c) => !c.rewardId));
    toast.info(`Free reward removed: ${reason}`);
  }, [rewardLine, selectedCustomerId, cartHasLineDeal]);
  const addReward = (r: RewardView) => {
    rewardFor.current = selectedCustomerId;
    setRedeemPoints(0);
    setCartItems((prev) => [...prev.filter((c) => !c.rewardId), {
      id: `reward-${Date.now()}`, name: `${r.name} (Free reward)`, price: 0, qty: 1,
      menuItemId: r.menuItemId, variantId: r.variantId, rewardId: r.id, rewardPoints: r.points,
    }]);
  };
  // The earliest order's timestamp for the seating timer in the sidebar
  const oldest = activeTableOrders.length > 0
    ? activeTableOrders[activeTableOrders.length - 1].createdAt
    : null;

  const selectedCustomerData = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customers.find((c) => c.id === selectedCustomerId) || null;
  }, [selectedCustomerId, customers]);

  const activeReservationForTable = useMemo(() => {
    if (selectedTableNum === null && !selectedTable) return null;
    const custName = selectedCustomerData?.name || activeTableOrders.find(o => o.customerName && o.customerName !== "Walk-in")?.customerName;
    const custPhone = selectedCustomerData?.phone || activeTableOrders.find(o => o.phone)?.phone;

    return reservations.find(r =>
      ((selectedTableNum !== null && String(r.tableNumber) === String(selectedTableNum)) ||
       (selectedTable && r.tableId === selectedTable.id) ||
       (custName && r.customerName.toLowerCase().trim() === custName.toLowerCase().trim()) ||
       (custPhone && r.customerPhone && r.customerPhone.replace(/\D/g, "") === custPhone.replace(/\D/g, ""))) &&
      r.status !== "cancelled" && r.status !== "completed"
    );
  }, [reservations, selectedTableNum, selectedTable, selectedCustomerData, activeTableOrders]);

  const currentAdvancePayment = useMemo(() => {
    if (activeReservationForTable?.advancePaid && Number(activeReservationForTable.advancePaid) > 0) {
      return Number(activeReservationForTable.advancePaid);
    }
    return activeTableOrders.reduce((sum, o) => sum + (o.advancePayment ? Number(o.advancePayment) : 0), 0);
  }, [activeReservationForTable, activeTableOrders]);

  const customerHistory = useMemo(() => {
    if (!selectedCustomerData) return null;
    const custOrders = orders.filter(o => orderBelongsToCustomer(o, selectedCustomerData));
    const avgBill = custOrders.length > 0 ? Math.round(custOrders.reduce((s, o) => s + Number(o.total), 0) / custOrders.length) : 0;
    const topItems: Record<string, number> = {};
    custOrders.forEach(o => (o.items || []).forEach(i => { topItems[i.name] = (topItems[i.name] || 0) + i.qty; }));
    const sortedTop = Object.entries(topItems).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      ...selectedCustomerData,
      orderCount: custOrders.length,
      totalSpent: selectedCustomerData.totalSpent || custOrders.reduce((s, o) => s + Number(o.total), 0),
      avgBill,
      topItems: sortedTop,
      recentOrders: custOrders.slice(0, 5),
    };
  }, [selectedCustomerData, orders]);

  const handleSelectCustomerForTable = (customerId: string) => {
    setSelectedCustomerId(customerId);
    if (selectedTableNum !== null) {
      const tNumStr = String(selectedTableNum);
      setTableCustomerMap(prev => {
        const updated = { ...prev, [tNumStr]: customerId };
        if (!customerId) delete updated[tNumStr];
        localStorage.setItem("ovenisto_table_customers", JSON.stringify(updated));
        return updated;
      });
    }
  };

  useEffect(() => {
    if (selectedTableNum === null) {
      setSelectedCustomerId("");
      return;
    }
    const tNumStr = String(selectedTableNum);
    if (tableCustomerMap[tNumStr]) {
      setSelectedCustomerId(tableCustomerMap[tNumStr]);
    } else {
      const orderWithCust = activeTableOrders.find(o => (o as any).customerId || (o.customerName && o.customerName !== "Walk-in"));
      if (orderWithCust) {
        const custId = (orderWithCust as any).customerId;
        const byId = custId ? customers.find(c => c.id === custId) : undefined;
        const matched = byId
          ?? customers.find(c => c.name === orderWithCust.customerName || (orderWithCust.phone && c.phone && c.phone.replace(/\D/g, "") === orderWithCust.phone.replace(/\D/g, "")));
        if (matched) {
          setSelectedCustomerId(matched.id);
          setTableCustomerMap(prev => {
            const updated = { ...prev, [tNumStr]: matched.id };
            localStorage.setItem("ovenisto_table_customers", JSON.stringify(updated));
            return updated;
          });
        } else {
          setSelectedCustomerId("");
        }
      } else {
        setSelectedCustomerId("");
      }
    }
  }, [selectedTableNum, tableCustomerMap, activeTableOrders, customers]);

  const formatPhoneNumber = (val: string): string => {
    const digitsOnly = val.replace(/\D/g, "").slice(0, 11);
    if (digitsOnly.length > 4) {
      return `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}`;
    }
    return digitsOnly;
  };

  const handleAddCustomerSubmit = async () => {
    if (!newCustomerForm.name.trim()) {
      toast.error("Customer name is required");
      return;
    }
    const cleanPhone = newCustomerForm.phone.replace(/\D/g, "");
    if (cleanPhone.length !== 11) {
      toast.error("Phone number must be exactly 11 digits (e.g. 0300-1234567)");
      return;
    }
    setCreatingCustomer(true);
    try {
      const created = await customerService.createCustomer({
        name: newCustomerForm.name.trim(),
        phone: newCustomerForm.phone.trim(),
        email: newCustomerForm.email.trim() || undefined,
        address: newCustomerForm.address.trim() || undefined,
        customerType: newCustomerForm.customerType,
      });
      setCustomers((prev) => [...prev, created]);
      handleSelectCustomerForTable(created.id);
      toast.success(`Customer ${created.name} added successfully!`);
      setShowCustomerAddDialog(false);
      setNewCustomerForm({ name: "", phone: "", email: "", address: "", customerType: "walk-in" });
    } catch (err: any) {
      toast.error(err?.message || "Failed to add customer");
    } finally {
      setCreatingCustomer(false);
    }
  };

  // ── Accept self-order ──

  const acceptSelfOrder = async (order: OrderRecord) => {
    setAcceptingId(order.id);
    try {
      markMine();
      await orderService.acceptSelfOrder(order.id);
      toast.success(`Table ${order.tableNumber} order accepted — now visible to kitchen`);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || "Failed to accept order");
    } finally {
      setAcceptingId(null);
    }
  };

  // Opens the themed decline dialog; Cancel there aborts, nothing is rejected.
  const rejectSelfOrder = (order: OrderRecord) => {
    setRejectReason("");
    setRejectTarget(order);
  };

  const confirmRejectSelfOrder = async () => {
    const order = rejectTarget;
    if (!order) return;
    const rawReason = rejectReason;
    setRejectTarget(null);
    setRejectingId(order.id);
    try {
      markMine();
      await orderService.rejectSelfOrder(order.id, rawReason || undefined);
      toast.success(`Table ${order.tableNumber} order declined`);
      await loadOrders();
    } catch (err: any) {
      toast.error(err?.message || "Failed to decline order");
    } finally {
      setRejectingId(null);
    }
  };

  // ── Cart ──

  const updateQty      = (id: string, d: number) => setCartItems((p) => p.map((o) => o.id === id ? { ...o, qty: Math.max(1, o.qty + d) } : o));
  const removeCartItem = (id: string)             => setCartItems((p) => p.filter((o) => o.id !== id));
  /** A deal redemption is one unit — removing any of its lines removes all
   *  of them, or a waiter could keep half a Fixed Bundle at its bundle
   *  price. Mirrors POS.tsx's removeDealGroup exactly. */
  const removeDealGroup = (dealLineId: string) => setCartItems((prev) => prev.filter((c) => c.dealLineId !== dealLineId));

  /** The cart's actual render rows: a plain item is its own row, but every
   *  CartItem sharing a dealLineId collapses into one row — mirrors
   *  POS.tsx's cartDisplayRows exactly. */
  const cartDisplayRows = useMemo(() => {
    const rows: ({ kind: "plain"; item: CartItem } | { kind: "deal"; dealLineId: string; dealName: string; items: CartItem[] })[] = [];
    const seenLineIds = new Set<string>();
    for (const item of cartItems) {
      if (item.dealLineId) {
        if (seenLineIds.has(item.dealLineId)) continue;
        seenLineIds.add(item.dealLineId);
        rows.push({
          kind: "deal",
          dealLineId: item.dealLineId,
          dealName: item.dealName || "Deal",
          items: cartItems.filter((c) => c.dealLineId === item.dealLineId),
        });
      } else {
        rows.push({ kind: "plain", item });
      }
    }
    return rows;
  }, [cartItems]);

  // ── Deals: add-to-cart — mirrors POS.tsx's addDealToCart family exactly,
  // priced at "Dine In" throughout since that's the only channel a waiter
  // ever sells on. Fixed Bundle and Buy X Get Y add their whole redemption
  // in one click; Customizable opens a choice dialog; % Discount opens an
  // eligible-item picker. ──
  const addDealToCart = (deal: DealRecord) => {
    if (isDealChannelBlocked(deal)) { toast.error(`"${deal.name}" is not available for Dine In orders`); return; }
    if (isDealOutOfStock(deal)) { toast.error(`"${deal.name}" is out of stock`); return; }
    if (deal.type === "combo") { addComboDealToCart(deal); return; }
    if (deal.type === "buy_x_get_y") { addBogoDealToCart(deal); return; }
    if (deal.type === "option_combo") { openDealCustomize(deal); return; }
    if (deal.type === "percentage") { openDealItemPicker(deal); return; }
  };

  const addComboDealToCart = (deal: DealRecord) => {
    if (deal.components.length === 0) { toast.error(`"${deal.name}" has no items configured`); return; }
    const rows = deal.components.map((c) => {
      const menuItem: any = menuItems.find((m) => m.id === c.menuItemId);
      const variant = c.variantId ? menuItem?.variants?.find((v: any) => v.id === c.variantId) : undefined;
      return { component: c, menuItem, variant, unitPrice: menuItem ? menuItemPrice(menuItem, variant) : 0 };
    });
    if (rows.some((r) => !r.menuItem)) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }

    const grossAmounts = rows.map((r) => r.unitPrice * r.component.qty);
    const savings = Math.max(0, grossAmounts.reduce((s, v) => s + v, 0) - dealChannelPrice(deal, "Dine In"));
    const discounts = allocateDealDiscount(savings, grossAmounts);

    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = rows.map((r, idx) => ({
      id: `${lineId}-${idx}`,
      name: `${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`,
      price: r.unitPrice, qty: r.component.qty, discount: discounts[idx], modifiers: [],
      menuItemId: r.component.menuItemId, variantId: r.component.variantId,
      dealId: deal.id, dealName: deal.name, dealLineId: lineId,
    }));
    setCartItems((prev) => [...prev, ...newItems]);
    toast.success(`${deal.name} added to cart`);
  };

  /** Each side is independently "Fixed" or "Customizable" — mirrors POS.tsx's
   *  addBogoDealToCart exactly. */
  const addBogoDealToCart = (deal: DealRecord) => {
    const buyMode = dealBogoSideMode(deal, "BUY");
    const getMode = dealBogoSideMode(deal, "GET");
    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = [];

    if (buyMode === "fixed") {
      const { buy } = dealBogoSides(deal);
      if (buy.length === 0) { toast.error(`"${deal.name}" is not configured correctly`); return; }
      for (const row of buy) {
        const menuItem: any = menuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        newItems.push({
          id: `${lineId}-buy-${newItems.length}`,
          name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}`,
          price: menuItemPrice(menuItem, variant), qty: row.qty, discount: 0, modifiers: [],
          menuItemId: row.menuItemId, variantId: row.variantId,
          dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealRole: "buy",
        });
      }
    }
    if (getMode === "fixed") {
      const { get } = dealBogoSides(deal);
      if (get.length === 0) { toast.error(`"${deal.name}" is not configured correctly`); return; }
      for (const row of get) {
        const menuItem: any = menuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = menuItemPrice(menuItem, variant);
        const variants = menuItem.variants ?? [];
        const cheapest = variants.length === 0 ? unitPrice : Math.min(...variants.map((v: any) => variantDineInPrice(v)));
        const cappedUnitPrice = capFreeUnitPrice(row.variantId, unitPrice, cheapest);
        const coveragePercent = dealChannelPercent(deal, "Dine In", 100);
        const freeUnitPrice = Math.round(cappedUnitPrice * (coveragePercent / 100) * 100) / 100;
        newItems.push({
          id: `${lineId}-get-${newItems.length}`,
          name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}${freeUnitPrice <= 0 ? "" : freeUnitPrice >= unitPrice ? " (Free)" : " (Discounted)"}`,
          price: unitPrice, qty: row.qty, discount: freeUnitPrice * row.qty, modifiers: [],
          menuItemId: row.menuItemId, variantId: row.variantId,
          dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealRole: "get",
        });
      }
    }

    if (buyMode === "customizable" || getMode === "customizable") {
      if (newItems.length > 0) setCartItems((prev) => [...prev, ...newItems]);
      setCustomizingDeal(deal);
      setCustomizingDealLineId(lineId);
      const initial: Record<string, string[]> = {};
      [
        ...(buyMode === "customizable" ? dealBogoOptionGroups(deal, "BUY") : []),
        ...(getMode === "customizable" ? dealBogoOptionGroups(deal, "GET") : []),
      ].forEach((g) => { initial[g.id] = []; });
      setDealGroupSelections(initial);
      setShowDealCustomize(true);
      return;
    }

    if (newItems.length === 0) { toast.error(`"${deal.name}" is not configured correctly`); return; }
    setCartItems((prev) => [...prev, ...newItems]);
    toast.success(`${deal.name} added to cart`);
  };

  const dealOptionKey = (menuItemId: string, variantId: string | null) => `${menuItemId}:${variantId ?? ""}`;

  const openDealCustomize = (deal: DealRecord) => {
    setCustomizingDeal(deal);
    setCustomizingDealLineId(null);
    const initial: Record<string, string[]> = {};
    deal.optionGroups.forEach((g) => { initial[g.id] = []; });
    setDealGroupSelections(initial);
    setShowDealCustomize(true);
  };

  const toggleDealOption = (groupId: string, key: string, maxSelections: number) => {
    setDealGroupSelections((prev) => {
      const current = prev[groupId] || [];
      if (current.includes(key)) return { ...prev, [groupId]: current.filter((k) => k !== key) };
      if (current.length >= maxSelections) {
        if (maxSelections === 1) return { ...prev, [groupId]: [key] };
        toast.error(`Max ${maxSelections} selection(s) for this step`);
        return prev;
      }
      return { ...prev, [groupId]: [...current, key] };
    });
  };

  const confirmDealCustomize = () => {
    if (!customizingDeal) return;
    const deal = customizingDeal;
    const groups = customizeGroups;
    const incomplete = groups.find((g) => (dealGroupSelections[g.id]?.length || 0) < g.minSelections);
    if (incomplete) { toast.error(`Select at least ${incomplete.minSelections} item(s) for "${incomplete.label}"`); return; }

    const picks: { groupId: string; bogoSide: "BUY" | "GET" | null; option: DealOptionItemForBogo }[] = [];
    for (const g of groups) {
      for (const key of dealGroupSelections[g.id] || []) {
        const option = g.options.find((o) => dealOptionKey(o.menuItemId, o.variantId) === key);
        if (option) picks.push({ groupId: g.id, bogoSide: g.bogoSide ?? null, option });
      }
    }
    if (picks.length === 0) { toast.error("Nothing selected"); return; }

    if (deal.type === "buy_x_get_y") {
      const lineId = customizingDealLineId ?? `deal-${deal.id}-${Date.now()}`;
      const newItems: CartItem[] = [];
      for (const { groupId, bogoSide, option } of picks) {
        const menuItem: any = menuItems.find((m) => m.id === option.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = option.variantId ? menuItem.variants?.find((v: any) => v.id === option.variantId) : undefined;
        const unitPrice = menuItemPrice(menuItem, variant) + (option.extraPrice || 0);
        if (bogoSide === "GET") {
          const coveragePercent = dealChannelPercent(deal, "Dine In", 100);
          const freeUnitPrice = Math.round(unitPrice * (coveragePercent / 100) * 100) / 100;
          newItems.push({
            id: `${lineId}-get-${newItems.length}`,
            name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}${freeUnitPrice <= 0 ? "" : freeUnitPrice >= unitPrice ? " (Free)" : " (Discounted)"}`,
            price: unitPrice, qty: 1, discount: freeUnitPrice, modifiers: [],
            menuItemId: option.menuItemId, variantId: option.variantId,
            dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealGroupId: groupId, dealRole: "get",
          });
        } else {
          newItems.push({
            id: `${lineId}-buy-${newItems.length}`,
            name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}`,
            price: unitPrice, qty: 1, discount: 0, modifiers: [],
            menuItemId: option.menuItemId, variantId: option.variantId,
            dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealGroupId: groupId, dealRole: "buy",
          });
        }
      }
      setCartItems((prev) => [...prev, ...newItems]);
      setShowDealCustomize(false);
      setCustomizingDeal(null);
      setCustomizingDealLineId(null);
      toast.success(`${deal.name} added to cart`);
      return;
    }

    const rows = picks.map(({ groupId, option }) => {
      const menuItem: any = menuItems.find((m) => m.id === option.menuItemId);
      const variant = option.variantId ? menuItem?.variants?.find((v: any) => v.id === option.variantId) : undefined;
      return { groupId, option, menuItem, variant, unitPrice: (menuItem ? menuItemPrice(menuItem, variant) : 0) + (option.extraPrice || 0) };
    });
    if (rows.some((r) => !r.menuItem)) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }

    const grossAmounts = rows.map((r) => r.unitPrice);
    const savings = Math.max(0, grossAmounts.reduce((s, v) => s + v, 0) - dealChannelPrice(deal, "Dine In"));
    const discounts = allocateDealDiscount(savings, grossAmounts);

    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = rows.map((r, idx) => ({
      id: `${lineId}-${idx}`,
      name: `${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`,
      price: r.unitPrice, qty: 1, discount: discounts[idx], modifiers: [],
      menuItemId: r.option.menuItemId, variantId: r.option.variantId,
      dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealGroupId: r.groupId,
    }));
    setCartItems((prev) => [...prev, ...newItems]);
    setShowDealCustomize(false);
    setCustomizingDeal(null);
    toast.success(`${deal.name} added to cart`);
  };

  const eligibleDealItems = useMemo(() => {
    if (!pickingDeal) return [];
    return menuItems.filter((m: any) =>
      pickingDeal.applicableItems.includes(m.id) ||
      (m.categoryId && pickingDeal.applicableCategories.includes(m.categoryId))
    );
  }, [pickingDeal, menuItems]);

  const openDealItemPicker = (deal: DealRecord) => {
    setPickingDeal(deal);
    setPickedDealItemId("");
    setPickedDealVariantId(null);
    setPickedDealQty(1);
    setShowDealItemPicker(true);
  };

  const confirmDealItemPick = () => {
    if (!pickingDeal || !pickedDealItemId) return;
    const deal = pickingDeal;
    const menuItem: any = menuItems.find((m) => m.id === pickedDealItemId);
    if (!menuItem) return;
    const variant = pickedDealVariantId ? menuItem.variants?.find((v: any) => v.id === pickedDealVariantId) : undefined;
    if ((menuItem.variants?.length ?? 0) > 0 && !variant) { toast.error("Pick a size"); return; }

    const unitPrice = menuItemPrice(menuItem, variant);
    const percent = dealChannelPercent(deal, "Dine In", deal.discountPercent ?? 0);
    const qty = Math.max(1, pickedDealQty);
    const discount = itemDealDiscount(deal, unitPrice, qty, percent);

    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItem: CartItem = {
      id: lineId,
      name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}`,
      price: unitPrice, qty, discount, modifiers: [],
      menuItemId: menuItem.id, variantId: variant?.id ?? null,
      dealId: deal.id, dealName: deal.name, dealLineId: lineId,
    };
    setCartItems((prev) => [...prev, newItem]);
    setShowDealItemPicker(false);
    setPickingDeal(null);
    toast.success(`${deal.name} added to cart`);
  };

  /** Same "genuinely 0 units makeable right now" check addToOrder/
   *  confirmAddWithOptions already run for a plain menu item, reused here so
   *  a deal can't be added when a menu item it needs is out of stock. */
  const isMenuItemOutOfStock = (menuItemId: string, variantId: string | null): boolean => {
    const menuItem = menuItems.find((m) => m.id === menuItemId);
    if (!menuItem) return true;
    const variant = variantId ? menuItem.variants?.find((v) => v.id === variantId) : undefined;
    const avail = calculateFoodAvailability(menuItem.recipes || [], variant?.id ?? null, ingredientStockMap, productionStockMap);
    return avail.isRestricted && avail.availableQuantity === 0;
  };

  /** Whether a deal can be redeemed at all right now, given live stock —
   *  mirrors POS.tsx's isDealOutOfStock exactly. */
  const isDealOutOfStock = (deal: DealRecord): boolean => {
    if (deal.type === "combo") {
      return deal.components.some((c) => isMenuItemOutOfStock(c.menuItemId, c.variantId));
    }
    if (deal.type === "option_combo") {
      return deal.optionGroups.some((g) => g.options.every((o) => isMenuItemOutOfStock(o.menuItemId, o.variantId)));
    }
    if (deal.type === "percentage") {
      const eligible = menuItems.filter((m) =>
        deal.applicableItems.includes(m.id) || (m.categoryId && deal.applicableCategories.includes(m.categoryId))
      );
      if (eligible.length === 0) return false;
      return eligible.every((m) => {
        const variants = m.variants || [];
        return variants.length === 0
          ? isMenuItemOutOfStock(m.id, null)
          : variants.every((v) => isMenuItemOutOfStock(m.id, v.id));
      });
    }
    // buy_x_get_y — each side independently, per its own Fixed/Customizable mode.
    const sideOutOfStock = (side: "BUY" | "GET"): boolean => {
      if (dealBogoSideMode(deal, side) === "fixed") {
        const rows = dealBogoSides(deal)[side === "BUY" ? "buy" : "get"];
        if (rows.length === 0) return false;
        return rows.some((r) => isMenuItemOutOfStock(r.menuItemId, r.variantId));
      }
      const groups = dealBogoOptionGroups(deal, side);
      if (groups.length === 0) return false;
      return groups.some((g) => g.options.every((o) => isMenuItemOutOfStock(o.menuItemId, o.variantId)));
    };
    return sideOutOfStock("BUY") || sideOutOfStock("GET");
  };

  /** Everything the rich deal card needs — mirrors POS.tsx's
   *  dealCardPricing exactly, priced at Dine In. */
  const dealCardPricing = (deal: DealRecord): {
    lines: string[];
    priceLabel: string;
    regularLabel: string | null;
    regularStrike: boolean;
    savingsPercent: number;
  } => {
    if (deal.type === "combo") {
      const rows = deal.components.map((c) => {
        const menuItem: any = menuItems.find((m) => m.id === c.menuItemId);
        const variant = c.variantId ? menuItem?.variants?.find((v: any) => v.id === c.variantId) : undefined;
        return { c, menuItem, variant };
      });
      const lines = rows.filter((r) => r.menuItem).map((r) => `${r.c.qty}x ${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`);
      const regular = rows.reduce((s, r) => (r.menuItem ? s + menuItemPrice(r.menuItem, r.variant) * r.c.qty : s), 0);
      const dealPrice = dealChannelPrice(deal, "Dine In");
      const savingsPercent = regular > dealPrice ? Math.round(((regular - dealPrice) / regular) * 100) : 0;
      return {
        lines,
        priceLabel: `Rs. ${dealPrice.toLocaleString()}`,
        regularLabel: regular > dealPrice ? `Rs. ${regular.toLocaleString()}` : null,
        regularStrike: true,
        savingsPercent,
      };
    }
    if (deal.type === "option_combo") {
      return {
        lines: deal.optionGroups.map((g) => g.label),
        priceLabel: `Rs. ${dealChannelPrice(deal, "Dine In").toLocaleString()}`,
        regularLabel: null,
        regularStrike: false,
        savingsPercent: 0,
      };
    }
    if (deal.type === "percentage") {
      const items = menuItems.filter((m: any) =>
        deal.applicableItems.includes(m.id) || (m.categoryId && deal.applicableCategories.includes(m.categoryId))
      );
      const lines = items.map((m: any) => m.name);
      const percent = dealChannelPercent(deal, "Dine In", deal.discountPercent ?? 0);
      const prices: number[] = [];
      items.forEach((m: any) => {
        if (m.variants?.length) m.variants.forEach((v: any) => prices.push(variantDineInPrice(v)));
        else prices.push(dineInPrice(m));
      });
      if (prices.length === 0) {
        return { lines, priceLabel: `${itemDealLabel(deal, percent)} OFF`, regularLabel: null, regularStrike: false, savingsPercent: percent };
      }
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      const afterMin = Math.round(min - itemDealDiscount(deal, min, 1, percent));
      const afterMax = Math.round(max - itemDealDiscount(deal, max, 1, percent));
      return {
        lines,
        priceLabel: afterMin === afterMax ? `Rs. ${afterMin.toLocaleString()}` : `Rs. ${afterMin.toLocaleString()} – ${afterMax.toLocaleString()}`,
        regularLabel: min === max ? `Rs. ${min.toLocaleString()}` : `Rs. ${min.toLocaleString()} – ${max.toLocaleString()}`,
        regularStrike: false,
        savingsPercent: Math.round((itemDealDiscount(deal, max, 1, percent) / max) * 100),
      };
    }
    // buy_x_get_y — a Fixed side lists its exact rows; a Customizable side
    // lists its group labels priced at the cheapest option in each.
    const lines: string[] = [];
    let buyTotal = 0, getTotal = 0, freeTotal = 0;

    if (dealBogoSideMode(deal, "BUY") === "fixed") {
      dealBogoSides(deal).buy.forEach((row) => {
        const menuItem: any = menuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) return;
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = menuItemPrice(menuItem, variant);
        buyTotal += unitPrice * row.qty;
        lines.push(`Buy ${row.qty}x ${menuItem.name}${variant ? ` (${variant.name})` : ""}`);
      });
    } else {
      dealBogoOptionGroups(deal, "BUY").forEach((g) => {
        const prices = g.options
          .map((o) => {
            const menuItem: any = menuItems.find((m) => m.id === o.menuItemId);
            if (!menuItem) return null;
            const variant = o.variantId ? menuItem.variants?.find((v: any) => v.id === o.variantId) : undefined;
            return menuItemPrice(menuItem, variant) + (o.extraPrice || 0);
          })
          .filter((p): p is number => p != null);
        if (prices.length === 0) return;
        buyTotal += Math.min(...prices);
        lines.push(`Buy: ${g.label}`);
      });
    }

    if (dealBogoSideMode(deal, "GET") === "fixed") {
      dealBogoSides(deal).get.forEach((row) => {
        const menuItem: any = menuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) return;
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = menuItemPrice(menuItem, variant);
        const variants = menuItem.variants ?? [];
        const cheapest = variants.length === 0 ? unitPrice : Math.min(...variants.map((v: any) => variantDineInPrice(v)));
        const cappedUnitPrice = capFreeUnitPrice(row.variantId, unitPrice, cheapest);
        const coveragePercent = dealChannelPercent(deal, "Dine In", 100);
        const freeUnitPrice = Math.round(cappedUnitPrice * (coveragePercent / 100) * 100) / 100;
        getTotal += unitPrice * row.qty;
        freeTotal += freeUnitPrice * row.qty;
        lines.push(`Get ${row.qty}x ${menuItem.name}${variant ? ` (${variant.name})` : ""}${freeUnitPrice <= 0 ? "" : freeUnitPrice >= unitPrice ? " (Free)" : " (Discounted)"}`);
      });
    } else {
      const coveragePercent = dealChannelPercent(deal, "Dine In", 100);
      dealBogoOptionGroups(deal, "GET").forEach((g) => {
        const prices = g.options
          .map((o) => {
            const menuItem: any = menuItems.find((m) => m.id === o.menuItemId);
            if (!menuItem) return null;
            const variant = o.variantId ? menuItem.variants?.find((v: any) => v.id === o.variantId) : undefined;
            return menuItemPrice(menuItem, variant) + (o.extraPrice || 0);
          })
          .filter((p): p is number => p != null);
        if (prices.length === 0) return;
        const minPrice = Math.min(...prices);
        const freeUnitPrice = Math.round(minPrice * (coveragePercent / 100) * 100) / 100;
        getTotal += minPrice;
        freeTotal += freeUnitPrice;
        lines.push(`Get: ${g.label}${freeUnitPrice <= 0 ? "" : freeUnitPrice >= minPrice ? " (Free)" : " (Discounted)"}`);
      });
    }

    const regular = buyTotal + getTotal;
    const dealPrice = Math.round(buyTotal + (getTotal - freeTotal));
    const savingsPercent = regular > 0 ? Math.round((freeTotal / regular) * 100) : 0;
    return {
      lines,
      priceLabel: `Rs. ${dealPrice.toLocaleString()}`,
      regularLabel: regular > dealPrice ? `Rs. ${regular.toLocaleString()}` : null,
      regularStrike: true,
      savingsPercent,
    };
  };

  const resetExpansion = () => {
    setExpandedItemId(null);
    setSelectedVariant(null);
    setSelectedModifierQtys({});
  };

  const addToOrder = (item: MenuItemRecord) => {
    if (!isServedAt(item.mealTypeIds, mealTimes, pktMinuteNow())) {
      toast.error(`${item.name} is not available now — served ${servingLabel(item.mealTypeIds, mealTimes)}`);
      return;
    }
    const hasVariants  = item.variants && item.variants.length > 0;
    const itemMods     = resolveModifiers(item);
    const hasModifiers = itemMods.length > 0;

    if (!hasVariants && !hasModifiers) {
      const avail = calculateFoodAvailability(item.recipes || [], null, ingredientStockMap, productionStockMap);
      if (avail.isRestricted && avail.availableQuantity === 0) {
        toast.error(`${item.name} is out of stock`);
        return;
      }
      const basePrice = dineInPrice(item);
      setCartItems((prev) => {
        const ex = prev.find((o) => o.id === item.id && !o.variant && !o.modifiers?.length);
        if (ex) return prev.map((o) => o === ex ? { ...o, qty: o.qty + 1 } : o);
        return [...prev, { id: item.id, menuItemId: item.id, variantId: null, cookingTime: item.cookingTime ?? 0, name: item.name, price: basePrice, qty: 1 }];
      });
      toast.success(`${item.name} added`);
      return;
    }

    if (expandedItemId === item.id) {
      resetExpansion();
    } else {
      setExpandedItemId(item.id);
      setSelectedVariant(null);
      setSelectedModifierQtys({});
    }
  };

  const confirmAddWithOptions = (item: MenuItemRecord) => {
    const hasVariants = item.variants && item.variants.length > 0;
    if (hasVariants && !selectedVariant) { toast.error("Please select a size"); return; }

    const avail = calculateFoodAvailability(item.recipes || [], selectedVariant?.id ?? null, ingredientStockMap, productionStockMap);
    if (avail.isRestricted && avail.availableQuantity === 0) {
      toast.error(`${item.name}${selectedVariant ? ` (${selectedVariant.name})` : ""} is out of stock`);
      return;
    }

    const itemMods  = resolveModifiers(item);
    const basePrice = selectedVariant ? selectedVariant.price : dineInPrice(item);
    const modsCost = Object.entries(selectedModifierQtys).reduce((sum, [mId, modQty]) => {
      const mod = itemMods.find((m: any) => m.id === mId || m.modifierId === mId);
      const unitPrice = resolveModifierPrice(mod, selectedVariant?.id);
      return sum + (unitPrice * modQty);
    }, 0);
    const totalPrice = basePrice + modsCost;
    const variantName = selectedVariant?.name;
    const modNames = Object.entries(selectedModifierQtys).map(([mId, modQty]) => {
      const mod = itemMods.find((m: any) => m.id === mId || m.modifierId === mId);
      const name = mod?.name ?? "";
      const unitPrice = resolveModifierPrice(mod, selectedVariant?.id);
      const pricePart = unitPrice > 0 ? ` (+${currency}${unitPrice * modQty})` : "";
      return modQty > 1 ? `${name} x${modQty}${pricePart}` : `${name}${pricePart}`;
    }).filter(Boolean);
    const modKey = Object.entries(selectedModifierQtys).map(([k, v]) => `${k}:${v}`).sort().join("-");
    const cartKey = `${item.id}-${variantName ?? "base"}-${modKey}`;

    setCartItems((prev) => {
      const ex = prev.find((c) => c.id === cartKey);
      if (ex) return prev.map((c) => c.id === cartKey ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, {
        id: cartKey, menuItemId: item.id, variantId: selectedVariant?.id ?? null, cookingTime: item.cookingTime ?? 0,
        name: variantName ? `${item.name} (${variantName})` : item.name,
        price: totalPrice, qty: 1, variant: variantName, modifiers: modNames,
        modifierIds: Object.entries(selectedModifierQtys).map(([mId, modQty]) => ({ modifierId: mId, qty: modQty })),
      }];
    });
    toast.success(`${item.name}${variantName ? ` (${variantName})` : ""} added`);
    resetExpansion();
  };

  const addWithoutExtras = (item: MenuItemRecord) => {
    const hasVariants = item.variants && item.variants.length > 0;
    if (hasVariants && !selectedVariant) { toast.error("Please select a size first"); return; }

    const avail = calculateFoodAvailability(item.recipes || [], selectedVariant?.id ?? null, ingredientStockMap, productionStockMap);
    if (avail.isRestricted && avail.availableQuantity === 0) {
      toast.error(`${item.name}${selectedVariant ? ` (${selectedVariant.name})` : ""} is out of stock`);
      return;
    }

    const basePrice   = selectedVariant ? selectedVariant.price : dineInPrice(item);
    const variantName = selectedVariant?.name;
    const cartKey     = `${item.id}-${variantName ?? "base"}-no-extras`;

    setCartItems((prev) => {
      const ex = prev.find((c) => c.id === cartKey);
      if (ex) return prev.map((c) => c.id === cartKey ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, { id: cartKey, menuItemId: item.id, variantId: selectedVariant?.id ?? null, cookingTime: item.cookingTime ?? 0, name: variantName ? `${item.name} (${variantName})` : item.name, price: basePrice, qty: 1, variant: variantName }];
    });
    toast.success(`${item.name} added`);
    resetExpansion();
  };

  // ── Place order ──

  // Pre-fills the Guests dialog (pax + linked reservation + customer) from a table's active
  // reservation, so the waiter sees the booked party size immediately instead of the table's
  // raw seating capacity — still freely adjustable via the +/- buttons or the dropdown below.
  const applyReservationToGuestsDialog = (res: Reservation) => {
    setSelectedReservationForSitting(res.id);
    if (res.guestCount) setGuestsCount(res.guestCount);
    const matchedCust = customers.find(c => c.name.toLowerCase() === res.customerName.toLowerCase() || (res.customerPhone && c.phone && c.phone.replace(/\D/g, "") === res.customerPhone.replace(/\D/g, "")));
    if (matchedCust && selectedTableNum !== null) {
      handleSelectCustomerForTable(matchedCust.id);
    }
  };

  const handlePlaceOrderClick = () => {
    if (selectedTable && selectedTable.status !== "occupied") {
      if (activeReservationForTable) {
        applyReservationToGuestsDialog(activeReservationForTable);
      } else {
        setGuestsCount(selectedTable.capacity);
      }
      setGuestsActionType("place-order");
      setShowGuestsDialog(true);
    } else {
      placeOrder(null);
    }
  };

  const handleStartSittingClick = () => {
    if (!selectedTable) return;
    if (activeReservationForTable) {
      applyReservationToGuestsDialog(activeReservationForTable);
    } else {
      setGuestsCount(selectedTable.capacity);
    }
    setGuestsActionType("start-sitting");
    setShowGuestsDialog(true);
  };

  const confirmGuestsCount = async () => {
    if (isSubmittingGuestsCount || startingSitting || placingOrder) return;
    setIsSubmittingGuestsCount(true);
    try {
      if (guestsActionType === "start-sitting") {
        await startSitting(guestsCount);
      } else if (guestsActionType === "place-order") {
        await placeOrder(guestsCount);
      }
      setSelectedReservationForSitting(null);
      setShowGuestsDialog(false);
    } catch (err) {
      console.error("Error in confirmGuestsCount", err);
      toast.error("Failed to complete action");
    } finally {
      setIsSubmittingGuestsCount(false);
    }
  };

  const placeOrder = async (guestsInput?: number | null) => {
    if (cartItems.length === 0 || selectedTableNum === null || placingOrder) return;
    setPlacingOrder(true);
    const subtotal = cartTotal;
    // Tax is charged on what's left after the order-level deal, and the server
    // keeps whatever `tax` we send while re-deriving the discount itself — so
    // these three must be computed off the same discounted base the backend
    // will use, or the saved total won't match the one the waiter just quoted.
    const taxable  = Math.max(0, subtotal - dealDiscount - pointsDiscount);
    const tax      = Math.round(taxable * (taxRate / 100));
    const total    = taxable + tax;
    try {
      markMine();
      // Precompute the table-occupy input BEFORE the network call — needed either way (fire
      // immediately if online, or deferred into the offline queue's postSync if not).
      const occupyTarget = (selectedTable && selectedTable.status !== "occupied") ? selectedTable : undefined;
      const occupyGuests = occupyTarget ? (guestsInput || occupyTarget.capacity) : 0;

      const created = await orderService.createOrder({
        type: "Dine In",
        tableNumber: selectedTableNum,
        customerId: selectedCustomerId || undefined,
        customerName: selectedCustomerData?.name || "Walk-in",
        phone: selectedCustomerData?.phone || undefined,
        ...(usedPoints > 0 ? { redeemPoints: usedPoints } : {}),
        ...(rewardLine ? { rewardId: rewardLine.rewardId } : {}),
        subtotal, discount: 0, tax, total,
        advancePayment: currentAdvancePayment > 0 ? currentAdvancePayment : undefined,
        paymentMethod: "Pending",
        orderSource: "waiter",
        items: cartItems.filter((i) => !i.rewardId).map((i) => ({
          menuItemId: i.menuItemId || null,
          variantId: i.variantId || null,
          cookingTime: i.cookingTime ?? null,
          name: i.name, price: i.price, qty: i.qty, discount: i.discount || 0, modifiers: i.modifiers ?? [],
          modifierIds: i.modifierIds ?? [],
          dealId: i.dealId || null, dealName: i.dealName || null, dealLineId: i.dealLineId || null,
          dealGroupId: i.dealGroupId || null, dealRole: i.dealRole || null,
        })),
      }, {
        sourceScreen: "waiter",
        postSync: occupyTarget
          ? {
              occupyTable: { tableId: occupyTarget.id, guests: occupyGuests },
              // A new sitting starts here — any self-order session left over from a previous,
              // improperly-ended visit to this table must not leak into it.
              endSelfOrderSessionForTableId: occupyTarget.id,
            }
          : undefined,
      });

      if (created.isQueuedOffline) {
        toast.warning(`Offline — order ${created.orderNumber} queued, will sync automatically`);
        // Print immediately, same as POS — the kitchen shouldn't wait on connectivity for a
        // ticket. The table-occupy side effect above is replayed by the sync engine once the
        // real order exists; firing it now against a fake offline id would just harmlessly 404.
        setPlacedOrderSlip({
          orderNumber: created.orderNumber,
          orderType: "Dine In",
          tableNumber: selectedTableNum,
          customerName: selectedCustomerData?.name || "Walk-in",
          customerPhone: selectedCustomerData?.phone || undefined,
          staffName: user?.name || "Waiter",
          items: cartItems.map((i) => ({
            name: i.name, qty: i.qty, price: i.price, discount: i.discount || 0,
            modifiers: i.modifiers ?? [], dealName: i.dealName || null,
          })),
          subtotal, discount: dealDiscount + pointsDiscount, tax, total,
          advancePayment: currentAdvancePayment > 0 ? currentAdvancePayment : undefined,
          netPayable: Math.max(0, total - currentAdvancePayment),
          paymentMethod: "Pending",
          dateStr: new Date().toLocaleDateString(),
          timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          restaurantName: settings?.restaurantName || "OVENISTO",
          restaurantAddress: settings?.address,
          restaurantPhone: settings?.phone,
          currency: currency || "Rs.",
        });
        setShowOrderPlacedModal(true);
      } else {
        if (occupyTarget) {
          // Don't hold the spinner on the table write — update local state
          // optimistically and let the request settle in the background
          // (useOrderEvents + the 180s poll reconcile it).
          tableService.updateTable(occupyTarget.id, {
            status: "occupied",
            currentOrderId: `${Date.now()}:${occupyGuests}`
          })
            .then(updated => setTables(prev => prev.map(t => t.id === occupyTarget.id ? updated : t)))
            .catch(() => {});
          tableService.notifySelfOrderSessionEnded(occupyTarget.id).catch(() => {});
        }
        toast.success("Order sent to kitchen!");
      }
      setCartItems([]);
      setIsOrderingMode(false);
      // Fire-and-forget: createOrder already emitted order:created, which
      // useOrderEvents turns into a loadOrders() — no need to block the button
      // on a full 200-order refetch.
      loadOrders();
    } catch (err: any) {
      toast.error(err?.message || "Failed to send order");
    } finally {
      setPlacingOrder(false);
    }
  };

  const startSitting = async (guestsInput: number) => {
    if (!selectedTable || startingSitting) return;
    setStartingSitting(true);
    try {
      markMine();
      const guests = guestsInput || selectedTable.capacity;
      const targetResId = selectedReservationForSitting || activeReservationForTable?.id;
      const targetRes = reservations.find(r => r.id === targetResId) || activeReservationForTable;

      if (targetRes) {
        if (targetRes.status !== "seated" && targetRes.status !== "completed") {
          try {
            await reservationService.update(targetRes.id, { status: "seated" });
          } catch (err) {
            console.error("Failed linking reservation status to seated", err);
          }
        }

        if (targetRes.preOrderItems && targetRes.preOrderItems.length > 0 && targetRes.status !== "completed" && !targetRes.orderId) {
          try {
            const createdOrder = await reservationService.convertToOrder(targetRes.id);
            toast.success(`Pre-order food sent to kitchen! Active Order #${createdOrder.orderNumber}`);
            await loadOrders();
            await loadReservations();
            await loadTables();
            return;
          } catch (err) {
            console.error("Error converting reservation pre-order to active order", err);
          }
        }
      }

      const wasAlreadyOccupied = selectedTable.status === "occupied";
      const updated = await tableService.updateTable(selectedTable.id, {
        status: "occupied",
        currentOrderId: `${Date.now()}:${guests}`
      });
      setTables(prev => prev.map(t => t.id === selectedTable.id ? updated : t));
      // Only clear self-order state when this newly occupies the table (a new
      // sitting) — not if somehow re-invoked on an already-occupied table with
      // a possibly still-active, legitimate self-order session.
      if (!wasAlreadyOccupied) {
        tableService.notifySelfOrderSessionEnded(selectedTable.id).catch(() => {});
      }
      toast.success(`Table ${selectedTable.number} session started`);
      await loadTables();
      await loadReservations();
    } catch {
      toast.error("Failed to start session");
    } finally {
      setStartingSitting(false);
    }
  };

  const endSitting = async () => {
    if (!selectedTable || selectedTableNum === null) return;
    if (activeTableOrders.some(o => o.hasPendingCancellationRequest)) {
      toast.warning("Cannot end sitting session while an order cancellation request is pending approval.");
      return;
    }
    if (hasUnpaid) {
      toast.warning("Please settle all active orders before ending the sitting session.");
      return;
    }
    const unservedOrders = activeTableOrders.filter(o => o.status === "pending" || o.status === "preparing");
    if (unservedOrders.length > 0) {
      toast.warning(`Cannot end sitting session while ${unservedOrders.length} order(s) are still being prepared in the kitchen. Please wait until food is Ready!`);
      return;
    }
    setEndingSitting(true);
    try {
      markMine();

      const uncompletedOrders = activeTableOrders.filter(o => o.status !== "completed");
      if (uncompletedOrders.length > 0) {
        const results = await Promise.allSettled(
          uncompletedOrders.map(o => orderService.updateOrderStatus(o.id, "completed"))
        );
        const failed = results
          .map((r, i) => ({ r, order: uncompletedOrders[i] }))
          .filter(({ r }) => r.status === "rejected");
        if (failed.length > 0) {
          console.error("Failed to complete orders during End Sitting:", failed.map(f => f.order.orderNumber));
          toast.warning(`Table released, but ${failed.length} order(s) could not be marked completed — check Live orders.`);
        }
      }

      if (activeReservationForTable && activeReservationForTable.status !== "completed") {
        await reservationService.update(activeReservationForTable.id, { status: "completed" }).catch(() => {});
      }

      await tableService.updateTable(selectedTable.id, { status: "available", currentOrderId: null });
      await tableService.notifySelfOrderSessionEnded(selectedTable.id).catch((err) => {
        console.error("Failed to clear self-order session on End Sitting — a stale session may linger until the next sitting starts at this table", err);
      });
      setTables(prev => prev.map(t => t.id === selectedTable.id ? { ...t, status: "available", currentOrderId: null } : t));
      setBillReqSet((p) => { const n = new Set(p); n.delete(selectedTableNum); return n; });
      if (selectedTableNum !== null) {
        const tNumStr = String(selectedTableNum);
        setTableCustomerMap(prev => {
          const updated = { ...prev };
          delete updated[tNumStr];
          localStorage.setItem("ovenisto_table_customers", JSON.stringify(updated));
          return updated;
        });
      }
      toast.success(`Table ${selectedTable.number} session ended`);
      setSelectedTableId(null);
      setCartItems([]);
      await loadOrders();
      await loadReservations();
    } catch {
      toast.error("Failed to end session");
    } finally {
      setEndingSitting(false);
    }
  };

  const openTableSlipFor = (tbl: TableRecord, tblOrders: OrderRecord[], overridePaymentMethod?: string) => {
    if (!tbl || tblOrders.length === 0) return;
    const slipItems: any[] = [];
    tblOrders.forEach((o) => {
      (o.items || []).forEach((item: any) => {
        slipItems.push({
          id: item.id,
          name: item.name,
          qty: Number(item.qty) || 1,
          price: Number(item.price) || 0,
          discount: Number(item.discount) || 0,
          modifiers: item.modifiers || [],
          notes: item.notes || null,
          dealName: item.dealName || null,
        });
      });
    });

    const subtotal = tblOrders.reduce((s, o) => s + Number(o.subtotal ?? o.total ?? 0), 0);
    const discountValue = tblOrders.reduce((s, o) => s + Number(o.discount || 0), 0);
    const taxValue = tblOrders.reduce((s, o) => s + Number(o.tax || 0), 0);
    const total = tblOrders.reduce((s, o) => s + Number(o.total || 0), 0);
    const advSum = tblOrders.reduce((s, o) => s + Number(o.advancePayment || 0), 0);

    const custName = tblOrders.find(o => o.customerName && o.customerName !== "Walk-in")?.customerName 
      || (tbl.id === selectedTableId ? selectedCustomerData?.name : undefined)
      || "Walk-in";
    const custPhone = tblOrders.find(o => o.phone)?.phone 
      || (tbl.id === selectedTableId ? selectedCustomerData?.phone : undefined)
      || "";

    const primaryOrder = tblOrders[0];

    setPlacedOrderSlip({
      orderNumber: tblOrders.map(o => o.orderNumber).join(", ") || (primaryOrder ? primaryOrder.orderNumber : "TABLE-" + tbl.number),
      orderType: "Dine In",
      tableNumber: Number(tbl.number),
      customerName: custName,
      customerPhone: custPhone,
      customerAddress: undefined,
      staffName: user?.name || "Waiter",
      items: slipItems,
      subtotal: subtotal,
      discount: discountValue,
      tax: taxValue,
      total: total,
      advancePayment: advSum > 0 ? advSum : undefined,
      netPayable: Math.max(0, total - advSum),
      paymentMethod: overridePaymentMethod || primaryOrder?.paymentMethod || "Cash",
      dateStr: new Date().toLocaleDateString(),
      timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      restaurantName: settings?.restaurantName || "OVENISTO",
      restaurantAddress: settings?.address,
      restaurantPhone: settings?.phone,
      currency: currency || "Rs.",
    });
    setShowOrderPlacedModal(true);
  };

  const openTableSlip = (overridePaymentMethod?: string) => {
    if (!selectedTable || activeTableOrders.length === 0) return;
    openTableSlipFor(selectedTable, activeTableOrders, overridePaymentMethod);
  };

  /** `settled` = the Pay Bill rows with the change already taken off (they add up to the table's bill). */
  const settleBilling = async (settled: PaymentSplit[]) => {
    if (!selectedTable || selectedTableNum === null) return;
    // The whole table's payment, for the toast and the slip.
    const paymentMethod = buildPaymentMethodString(settled) || settlePaymentMethod;
    setSettlingBillingState(true);
    try {
      markMine();
      if (activeReservationForTable && activeReservationForTable.status !== "completed") {
        await reservationService.update(activeReservationForTable.id, { status: "completed" }).catch(() => {});
      }
      const unpaidOrders = activeTableOrders.filter(isOrderUnpaid);
      if (unpaidOrders.length > 0) {
        const isReservationDineIn = Boolean(activeReservationForTable);
        // A booking advance that no order carries yet goes on one of them, so Cash Hub credits this
        // waiter only with what they collected — the advance is on whoever took it.
        const advancePlan = planTableAdvance(
          unpaidOrders.map((o) => ({ total: Number(o.total || 0), advancePayment: Number(o.advancePayment || 0) })),
          Number(activeReservationForTable?.advancePaid || 0)
        );
        // Each order stores its own share of the table's payment. Writing the whole table's string to
        // every order made Cash Hub book the table's amounts once per order.
        const orderMethods = allocatePaymentToOrders(settled, advancePlan.dues);

        await Promise.all(
          unpaidOrders.map((o, i) => {
            const orderMethod = orderMethods[i] || paymentMethod;
            const mLower = orderMethod.toLowerCase();
            const isCashMethod = mLower.includes("cash") && !mLower.includes("jazz") && !mLower.includes("easy") && !mLower.includes("online") && !mLower.includes("card") && !mLower.includes("mobile") && !mLower.includes("paisa");
            const shouldBeApproved = !isCashMethod || isReservationDineIn;
            const carriesAdvance = i === advancePlan.targetIndex && activeReservationForTable;
            return orderService.updateOrder(o.id, {
              paymentMethod: orderMethod,
              cashApproved: shouldBeApproved,
              ...(carriesAdvance ? { reservationId: activeReservationForTable.id } : {}),
            });
          })
        );
        await loadOrders();
        await loadReservations();
      }
      setBillReqSet((p) => { const n = new Set(p); n.delete(selectedTableNum); return n; });
      if (selectedTableNum !== null) {
        const tNumStr = String(selectedTableNum);
        setTableCustomerMap(prev => {
          const updated = { ...prev };
          delete updated[tNumStr];
          localStorage.setItem("ovenisto_table_customers", JSON.stringify(updated));
          return updated;
        });
      }
      toast.success(`Table ${selectedTable.number} settled via ${paymentMethod}`);
      setShowBillDialog(false);
      setShowPayBillDialog(false);
      openTableSlip(paymentMethod);
    } catch {
      toast.error("Failed to settle billing");
    } finally {
      setSettlingBillingState(false);
    }
  };

  const moveTableSession = async (targetTableId: string) => {
    const targetTable = tables.find(t => t.id === targetTableId);
    if (!selectedTable || !targetTable) return;
    setMovingTable(true);
    try {
      markMine();
      if (activeTableOrders.length > 0) {
        await Promise.all(
          activeTableOrders.map((o) =>
            orderService.updateOrder(o.id, { tableNumber: Number(targetTable.number) })
          )
        );
        await loadOrders();
      }
      await Promise.all([
        tableService.updateTable(selectedTable.id, { status: "available", currentOrderId: null }),
        tableService.updateTable(targetTable.id, { status: "occupied", currentOrderId: selectedTable.currentOrderId })
      ]);
      // The sitting is now tied to a different physical table/QR code — the
      // self-order session (if any) at either the vacated source table or the
      // newly-occupied target table belongs to a different sitting and must
      // not be reachable by a fresh scan of either.
      tableService.notifySelfOrderSessionEnded(selectedTable.id).catch(() => {});
      tableService.notifySelfOrderSessionEnded(targetTable.id).catch(() => {});
      setTables(prev => prev.map(t =>
        t.id === selectedTable.id ? { ...t, status: "available", currentOrderId: null } :
        t.id === targetTable.id ? { ...t, status: "occupied", currentOrderId: selectedTable.currentOrderId } : t
      ));
      if (billReqSet.has(Number(selectedTable.number))) {
        setBillReqSet(p => {
          const n = new Set(p);
          n.delete(Number(selectedTable.number));
          n.add(Number(targetTable.number));
          return n;
        });
      }
      if (selectedTableNum !== null) {
        const fromStr = String(selectedTableNum);
        const toStr = String(targetTable.number);
        setTableCustomerMap(prev => {
          const updated = { ...prev };
          if (updated[fromStr]) {
            updated[toStr] = updated[fromStr];
            delete updated[fromStr];
          }
          localStorage.setItem("ovenisto_table_customers", JSON.stringify(updated));
          return updated;
        });
      }
      toast.success(`Moved sitting session to Table ${targetTable.number}`);
      setSelectedTableId(targetTable.id);
      setShowMoveDialog(false);
    } catch {
      toast.error("Failed to move table session");
    } finally {
      setMovingTable(false);
    }
  };

  const printActiveBill = () => {
    openTableSlip();
  };

  const [searchQuery, setSearchQuery] = useState("");

  const getElapsed = (dateStr?: string | null) => {
    if (!dateStr) return "";
    const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
    return diff < 60 ? `${diff}m` : `${Math.floor(diff / 60)}h ${diff % 60}m`;
  };

  /** Groups raw order items into deals & plain items for consistent POS-aligned receipts */
  const groupOrderItemsForDisplay = (rawItems: any[]) => {
    type DisplayRow =
      | { kind: "deal"; dealKey: string; dealName: string; items: any[]; gross: number; discount: number; netTotal: number }
      | { kind: "plain"; item: any };

    const rows: DisplayRow[] = [];
    const dealGroups: Record<string, { dealName: string; items: any[] }> = {};

    for (const item of rawItems) {
      let dealKey: string | null = null;
      let dealName: string | null = null;

      if (item.dealLineId) {
        dealKey = item.dealLineId;
        dealName = item.dealName || "Deal";
      } else if (item.dealName) {
        dealKey = `deal-${item.dealName}-${item.orderNum || item.orderNumber || ""}`;
        dealName = item.dealName;
      } else if (item.name && item.name.includes(":") && (item.name.includes("(Free)") || item.name.includes("(Discounted)") || item.name.toLowerCase().includes("deal"))) {
        // A plain per-line discount does NOT make an item a deal — only
        // dealId/dealName or an explicit deal marker in the name does.
        const parts = item.name.split(":");
        dealName = parts[0].trim();
        dealKey = `deal-prefix-${dealName}-${item.orderNum || item.orderNumber || ""}`;
      }

      if (dealKey && dealName) {
        if (!dealGroups[dealKey]) {
          dealGroups[dealKey] = { dealName, items: [] };
        }
        const cleanName = item.name && item.name.startsWith(`${dealName}:`)
          ? item.name.replace(`${dealName}:`, "").trim()
          : item.name;
        dealGroups[dealKey].items.push({ ...item, name: cleanName });
      } else {
        rows.push({ kind: "plain", item });
      }
    }

    const dealRows: DisplayRow[] = Object.entries(dealGroups).map(([key, group]) => {
      const gross = group.items.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0);
      const discount = group.items.reduce((s, i) => s + Number(i.discount || 0), 0);
      const netTotal = Math.max(0, gross - discount);

      return {
        kind: "deal",
        dealKey: key,
        dealName: group.dealName,
        items: group.items,
        gross,
        discount,
        netTotal,
      };
    });

    return [...dealRows, ...rows];
  };

  const handleTableClick = (t: TableRecord) => {
    setSelectedTableId(t.id);
    setCartItems([]);
    resetExpansion();
    setMenuCategory("All");
    setIsOrderingMode(false);
  };

  if (loading) {
    return (
      <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 min-h-[calc(100vh-6.5rem)] min-w-0" aria-busy="true">
        <div className="w-full lg:w-80 xl:w-96 shrink-0 rounded-2xl border border-border bg-card p-4 space-y-3">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
        <div className="flex-1 min-w-0 space-y-4">
          <Skeleton className="h-14 w-full rounded-xl" />
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-2xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 min-h-[calc(100vh-6.5rem)] lg:h-[calc(100vh-6.5rem)] min-w-0">

      {/* ── LEFT COLUMN: Selected Table Panel OR Cart Selection (Top-to-Bottom Fixed) ── */}
      {!isOrderingMode ? (
        <div className={cn(
          "w-full lg:w-80 xl:w-96 shrink-0 flex flex-col h-full bg-card border border-border rounded-2xl p-4 lg:p-4.5 select-none transition-all shadow-xs overflow-hidden",
          !selectedTable && "hidden xl:flex"
        )}>
          {!selectedTable ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <UtensilsCrossed className="h-10 w-10 text-muted-foreground/30 animate-pulse" />
              <h3 className="font-bold text-sm text-foreground">No Table Selected</h3>
              <p className="text-xs text-muted-foreground max-w-[240px]">
                Select any table from the floor plan to start a sitting session or take orders.
              </p>
            </div>
          ) : (
            <div className="flex flex-col h-full justify-between gap-2.5 overflow-hidden">
              
              {/* Top / Middle Scroll-Safe Container */}
              <div className="space-y-2.5 min-h-0 flex flex-col flex-1 overflow-hidden">
                
                {/* Header info */}
                <div className="flex items-center justify-between border-b border-border pb-2.5 shrink-0">
                  <div className="space-y-0.5">
                    <h3 className="font-semibold text-base text-foreground tracking-tight">Table {selectedTable.number}</h3>
                    <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">{selectedTable.floor || "Main Hall"}</p>
                    {tableStatus !== "available" && selectedTable.occupiedByName && (
                      <p className="text-[11px] text-primary/85 font-semibold mt-0.5">
                        {selectedTable.occupiedByRole} : {selectedTable.occupiedByName}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className={cn(
                      "text-[9px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider leading-none border-none",
                      tableStatus === "available" && "bg-success/10 text-success hover:bg-success/10",
                      tableStatus === "occupied" && "bg-primary/10 text-primary hover:bg-primary/10",
                      tableStatus === "bill-requested" && "bg-destructive/20 text-destructive hover:bg-destructive/20 animate-pulse",
                      tableStatus === "reserved" && "bg-warning/10 text-warning hover:bg-warning/10",
                      tableStatus === "maintenance" && "bg-muted text-muted-foreground hover:bg-muted",
                    )}>
                      {tableStatus === "available" ? "Free" : tableStatus}
                    </Badge>
                    <Button aria-label="Close"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 rounded-full lg:hidden flex items-center justify-center border border-border bg-card"
                      onClick={() => setSelectedTableId(null)}
                    >
                      <X className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                </div>

                {/* Customer Association */}
                <div className="bg-muted/50 rounded-xl p-2.5 border border-border space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Customer Association</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select value={selectedCustomerId || "walk-in"} onValueChange={(val) => handleSelectCustomerForTable(val === "walk-in" ? "" : val)}>
                      <SelectTrigger className="flex-1 h-9 text-xs font-semibold rounded-lg bg-card border-border">
                        <User className="h-3.5 w-3.5 mr-1.5 shrink-0 text-muted-foreground" />
                        <SelectValue placeholder="Walk-in Customer" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="walk-in">Walk-in Customer</SelectItem>
                        {customers.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name} {c.phone ? `(${c.phone})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button variant="outline" size="icon" className="h-9 w-9 shrink-0 rounded-lg bg-card" onClick={() => setShowCustomerAddDialog(true)} title="Add New Customer" aria-label="Add New Customer">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                    {selectedCustomerId && (
                      <Button variant="outline" size="icon" className="h-9 w-9 shrink-0 rounded-lg bg-card" onClick={() => setShowCustomerHistoryDialog(true)} title="View Customer History" aria-label="View Customer History">
                        <History className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                  {selectedCustomerData && (
                    <div className="flex items-center gap-1.5 text-[10px] pt-0.5">
                      <span className="text-muted-foreground truncate">{selectedCustomerData.phone || "No phone"} {selectedCustomerData.address ? `• ${selectedCustomerData.address}` : ""}</span>
                      {selectedCustomerData.customerType === "corporate" && (
                        <Badge variant="secondary" className="text-[9px] bg-info/10 text-info gap-0.5 shrink-0"><Building2 className="h-2.5 w-2.5" />Corp</Badge>
                      )}
                      {selectedCustomerData.customerType === "vip" && (
                        <Badge variant="secondary" className="text-[9px] bg-warning/10 text-warning gap-0.5 shrink-0"><Crown className="h-2.5 w-2.5" />VIP</Badge>
                      )}
                    </div>
                  )}
                </div>

                {/* Add New Customer — inline card (replaces the seating details while open) */}
                {showCustomerAddDialog && (
                  <Card className="shadow-sm border-primary/30 min-h-0 flex-1 overflow-y-auto">
                    <CardHeader className="p-3 pb-2">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <User className="h-4 w-4 text-primary" />
                        Add New Customer
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5 p-3 pt-0">
                      <div className="space-y-1">
                        <Label htmlFor="wp-new-customer-name" className="text-xs font-semibold">Customer Name *</Label>
                        <Input
                          id="wp-new-customer-name"
                          value={newCustomerForm.name}
                          onChange={(e) => setNewCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                          placeholder="Enter customer name"
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="wp-new-customer-phone" className="text-xs font-semibold">Phone Number (11 Digits) *</Label>
                        <Input
                          id="wp-new-customer-phone"
                          value={newCustomerForm.phone}
                          onChange={(e) => setNewCustomerForm(prev => ({ ...prev, phone: formatPhoneNumber(e.target.value) }))}
                          placeholder="0300-1234567"
                          maxLength={12}
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="wp-new-customer-email" className="text-xs font-semibold">Email Address (Optional)</Label>
                        <Input
                          id="wp-new-customer-email"
                          type="email"
                          value={newCustomerForm.email}
                          onChange={(e) => setNewCustomerForm(prev => ({ ...prev, email: e.target.value }))}
                          placeholder="customer@email.com"
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="wp-new-customer-address" className="text-xs font-semibold">Address (Optional)</Label>
                        <Input
                          id="wp-new-customer-address"
                          value={newCustomerForm.address}
                          onChange={(e) => setNewCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                          placeholder="Address..."
                          className="h-10 text-xs rounded-xl"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="wp-new-customer-type" className="text-xs font-semibold">Customer Type</Label>
                        <Select
                          value={newCustomerForm.customerType}
                          onValueChange={(val) => setNewCustomerForm(prev => ({ ...prev, customerType: val }))}
                        >
                          <SelectTrigger id="wp-new-customer-type" className="h-10 text-xs rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="walk-in">Standard / Walk-in</SelectItem>
                            {["Super Admin", "Admin", "Manager"].includes(user?.role ?? "") && <SelectItem value="corporate">Corporate</SelectItem>}
                            <SelectItem value="vip">VIP</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <Button variant="outline" onClick={() => setShowCustomerAddDialog(false)} className="h-10 rounded-xl">Cancel</Button>
                        <Button className="gradient-primary text-primary-foreground font-bold rounded-xl h-10" onClick={handleAddCustomerSubmit} disabled={creatingCustomer}>
                          {creatingCustomer ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Plus className="h-4 w-4 mr-1" />}
                          Save Customer
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Seating Details */}
                {showCustomerAddDialog ? null : tableStatus === "available" ? (
                  <div className="space-y-4 py-3 flex-1 flex flex-col justify-center">
                    <div className="bg-muted/50 rounded-xl p-4 border border-border text-center space-y-1">
                      <p className="text-xs text-muted-foreground">This table is currently free.</p>
                      <p className="text-xs font-bold text-foreground">Capacity: {selectedTable.capacity} Seats</p>
                    </div>
                    
                    <div className="flex flex-col gap-2.5">
                      <Button 
                        onClick={handleStartSittingClick} 
                        disabled={startingSitting} 
                        className="gradient-primary text-primary-foreground font-bold rounded-xl h-11 w-full flex items-center justify-center gap-2 shadow-sm transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-70"
                      >
                        {startingSitting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                        Start Sitting
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 min-h-0 flex-1 flex flex-col overflow-hidden">
                    {/* Seating stats */}
                    <div className="bg-muted/50 rounded-xl p-2.5 border border-border space-y-1.5 text-xs shrink-0">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Active Session:</span>
                        <strong className="text-foreground">#{activeTableOrders[0]?.orderNumber || "Session Active"}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Guests Count:</span>
                        <strong className="text-foreground">{getGuestsCount(selectedTable)} Pax</strong>
                      </div>
                      {activeTableOrders.length > 0 && oldest && (
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground">Time elapsed:</span>
                          <strong className="text-primary flex items-center gap-1 font-bold">
                            <Clock className="h-3.5 w-3.5" /> {getElapsed(oldest)}
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* Active Orders List (compact inner scroll) */}
                    {activeTableOrders.length > 0 && (
                      <div className="space-y-1.5 min-h-0 flex-1 flex flex-col overflow-hidden">
                        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider shrink-0">Active Orders ({activeTableOrders.length})</p>
                        <div className="space-y-1.5 overflow-y-auto pr-1 flex-1 min-h-[50px] max-h-[140px]">
                          {activeTableOrders.map((o) => {
                            const maxCookingTime = o.items.reduce((max, item) => Math.max(max, item.cookingTime || 0), 0);
                            const cookLimitMinutes = maxCookingTime > 0 ? maxCookingTime : 15;
                            
                            // Elapsed wait time (since order was created) - shown for pending orders
                            const elapsedMs = clock.getTime() - new Date(o.createdAt).getTime();
                            const elapsedSec = Math.floor(elapsedMs / 1000);
                            const elapsedFormatted = elapsedSec < 60 
                              ? `${elapsedSec}s` 
                              : `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

                            // Remaining cooking time (since cooking started, i.e., order was updated to preparing) - shown for preparing orders
                            const prepStart = o.status === "preparing" && o.updatedAt ? new Date(o.updatedAt).getTime() : new Date(o.createdAt).getTime();
                            const elapsedPrepMs = clock.getTime() - prepStart;
                            const elapsedPrepSec = Math.floor(elapsedPrepMs / 1000);
                            const remainingSec = Math.max(0, cookLimitMinutes * 60 - elapsedPrepSec);
                            const countdownText = remainingSec === 0 ? "Overdue" : `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")} left`;

                            return (
                              <div key={o.id} className="bg-muted/50 border border-border rounded-xl p-2 space-y-1 text-xs">
                                <div className="flex justify-between items-center">
                                  <span className="font-bold text-foreground">Order #{o.orderNumber}</span>
                                  <Badge variant="outline" className={cn(
                                    "text-[9px] px-1.5 py-0.2 rounded-full font-bold uppercase",
                                    statusTone(o.status).badge,
                                    o.status === "ready" && "animate-pulse",
                                    o.status === "completed" && "font-bold",
                                  )}>
                                    {o.status === "completed" ? "SERVED" : o.status}
                                  </Badge>
                                </div>
                                
                                {o.status === "pending" && (
                                  <div className="flex justify-between text-[11px] text-muted-foreground">
                                    <span>Wait Time:</span>
                                    <span className="font-semibold text-foreground">{elapsedFormatted}</span>
                                  </div>
                                )}

                                {o.status === "preparing" && (
                                  <div className="flex justify-between text-[11px] text-muted-foreground">
                                    <span>Remaining:</span>
                                    <span className={cn("font-semibold", remainingSec < 120 ? "text-destructive" : "text-success")}>
                                      {countdownText}
                                    </span>
                                  </div>
                                )}
                                
                                {o.status === "ready" && (
                                  <p className="text-[11px] font-bold text-success flex items-center gap-1">
                                    <Check className="h-3 w-3" /> Ready to serve
                                  </p>
                                )}

                                {o.status === "completed" && (
                                  <p className="text-[11px] font-bold text-success flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3" /> Food served to table
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {currentAdvancePayment > 0 && !isSessionPaid && (() => {
                      const grandTotal = activeTableOrders.reduce((s, o) => s + Number(o.total), 0);
                      const netDue = Math.max(0, grandTotal - currentAdvancePayment);
                      return (
                        <div className="bg-warning/10 border border-warning/20 text-warning rounded-xl p-2 text-center text-xs font-bold flex flex-col items-center justify-center gap-0.5 select-none shrink-0">
                          <div className="flex items-center gap-1.5 font-semibold text-[11px]">
                            <CreditCard className="h-3.5 w-3.5" /> Advance Paid: {currency} {currentAdvancePayment.toLocaleString()}
                          </div>
                          <span className="text-[10px] font-medium text-warning/90">
                            Remaining Due: {currency} {netDue.toLocaleString()} (Pay bill when food ready)
                          </span>
                        </div>
                      );
                    })()}

                    {isSessionPaid && (() => {
                      const hasUnservedFood = activeTableOrders.some(o => o.status === "pending" || o.status === "preparing");
                      return (
                        <div className="bg-success/10 border border-success/20 text-success rounded-xl p-2 text-center text-xs font-semibold flex items-center justify-center gap-1.5 select-none animate-pulse shrink-0">
                          <Check className="h-3.5 w-3.5" /> {hasUnservedFood ? "Billing Paid" : "Billing Paid — Awaiting End Sitting"}
                        </div>
                      );
                    })()}

                    {hasPendingCancellationOnTable && (
                      <div className="bg-warning/15 border border-warning/30 text-warning rounded-xl p-2 text-center text-[11px] font-semibold flex items-center justify-center gap-1.5 select-none shrink-0 animate-pulse">
                        <Clock className="h-3.5 w-3.5 text-warning shrink-0" />
                        Cancellation Pending Approval — Bill Locked
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Action Grid & Financial Summary */}
              {tableStatus !== "available" && (
                <div className="space-y-2.5 shrink-0 pt-2 border-t border-border">
                  {/* Actions Grid */}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      onClick={() => setIsOrderingMode(true)}
                      className="gradient-primary text-primary-foreground font-bold rounded-xl h-10 w-full flex items-center justify-center gap-1.5 shadow-sm text-xs transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" /> Place Order
                    </Button>
                    <Button 
                      onClick={() => {
                        const totalBill = activeTableOrders.reduce((s, o) => s + Number(o.total), 0);
                        const adv = currentAdvancePayment;
                        const netDue = Math.max(0, totalBill - adv);
                        setSettlePaymentMethod("Cash");
                        setWaiterGivenAmount(netDue);
                        setWaiterPaymentEntries([]);
                        setShowPayBillDialog(true);
                      }} 
                      disabled={!canPayBill || settlingBillingState} 
                      className="bg-success hover:bg-success/90 disabled:opacity-50 text-success-foreground font-bold rounded-xl h-10 w-full flex items-center justify-center gap-1.5 shadow-sm transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] text-xs border-none"
                    >
                      {settlingBillingState ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CreditCard className="h-3.5 w-3.5" />
                      )}
                      Pay Bill
                    </Button>
                    <Button 
                      onClick={() => setShowOrdersDialog(true)}
                      variant="outline"
                      className="font-bold border-border bg-card hover:bg-muted rounded-xl h-10 w-full flex items-center justify-center gap-1.5 text-xs transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                    >
                      <Eye className="h-3.5 w-3.5" /> View Order
                    </Button>
                    <Button 
                      onClick={() => setShowBillDialog(true)} 
                      disabled={activeTableOrders.length === 0}
                      variant="outline"
                      className="font-bold border-border bg-card hover:bg-muted rounded-xl h-10 w-full flex items-center justify-center gap-1.5 text-xs transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                    >
                      <Receipt className="h-3.5 w-3.5" /> View Bill
                    </Button>
                    <Button 
                      onClick={() => setShowMoveDialog(true)} 
                      disabled={movingTable}
                      variant="outline"
                      className="font-bold border-border bg-card hover:bg-muted rounded-xl h-10 w-full flex items-center justify-center gap-1.5 text-xs transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                    >
                      {movingTable ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CornerUpRight className="h-3.5 w-3.5" />
                      )}
                      Move
                    </Button>
                    <Button 
                      onClick={() => setShowEndSittingConfirm(true)}
                      disabled={endingSitting}
                      variant="destructive"
                      className="font-bold rounded-xl h-10 w-full flex items-center justify-center gap-1.5 shadow-sm text-xs transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                    >
                      {endingSitting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Power className="h-3.5 w-3.5" />
                      )}
                      End Sitting
                    </Button>
                  </div>

                  {/* Financial Summary */}
                  {activeTableOrders.length > 0 && (() => {
                    const subtotalSum = activeTableOrders.reduce((s, o) => s + Number(o.subtotal), 0);
                    const taxSum = activeTableOrders.reduce((s, o) => s + Number(o.tax), 0);
                    const totalSum = activeTableOrders.reduce((s, o) => s + Number(o.total), 0);
                    const advanceSum = activeTableOrders.reduce((s, o) => s + Number(o.advancePayment || 0), 0);
                    const netPayable = Math.max(0, totalSum - advanceSum);

                    return (
                      <div className="border-t border-border pt-2 space-y-1 select-none">
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>Price</span>
                          <span>{currency} {subtotalSum.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-[11px] text-muted-foreground">
                          <span>Tax ({taxRate}%)</span>
                          <span>{currency} {taxSum.toLocaleString()}</span>
                        </div>
                        {advanceSum > 0 && (
                          <div className="flex justify-between text-[11px] text-success font-semibold">
                            <span>Advance Paid Credit</span>
                            <span>- {currency} {advanceSum.toLocaleString()}</span>
                          </div>
                        )}
                        <Separator className="bg-border my-1" />
                        <div className="flex justify-between text-xs font-semibold text-foreground">
                          <span>{advanceSum > 0 ? "Net Amount Due" : "Grand Total"}</span>
                          <span className="text-primary font-bold text-sm">
                            {currency} {netPayable.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Cart Selection Column in Ordering Mode */
        <div className="w-full lg:w-80 xl:w-96 shrink-0 flex flex-col justify-between h-full bg-card/60 backdrop-blur-md border border-border/80 rounded-2xl p-3.5 sm:p-4 space-y-3 select-none overflow-hidden shadow-xs">
          <div className="space-y-3 flex-grow overflow-hidden flex flex-col min-h-0">
            <div className="flex items-center justify-between border-b border-border/60 pb-2.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <ShoppingCart className="h-4 w-4 text-primary" /> Cart Selection
                </span>
                {cartItems.length > 0 && (
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold px-1.5 py-0 h-4">
                    {cartItems.reduce((s, c) => s + c.qty, 0)}
                  </Badge>
                )}
              </div>
              {cartItems.length > 0 && (
                <button
                  onClick={() => setCartItems([])}
                  className="text-[11px] font-medium text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors px-1.5 py-0.5 rounded-md hover:bg-destructive/10"
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              )}
            </div>

            {/* Cart Item rows */}
            <div className="space-y-2 overflow-y-auto pr-0.5 flex-1 min-h-0 scrollbar-thin">
              {cartItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full py-12 text-center text-muted-foreground select-none">
                  <div className="h-14 w-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-2.5 text-primary/70 shadow-inner">
                    <ShoppingCart className="h-7 w-7" />
                  </div>
                  <p className="text-xs font-bold text-foreground">Your cart is empty</p>
                  <p className="text-[11px] text-muted-foreground mt-1 max-w-[190px] leading-relaxed">
                    Select menu items or deals to build the table order
                  </p>
                </div>
              ) : (
                cartDisplayRows.map((row) => {
                  if (row.kind === "deal") {
                    const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
                    const discount = row.items.reduce((s, i) => s + (i.discount || 0), 0);
                    const netTotal = gross - discount;

                    return (
                      <div
                        key={row.dealLineId}
                        className="rounded-xl border border-primary/25 bg-primary/[0.04] p-2.5 sm:p-3 space-y-2 hover:border-primary/40 transition-all shadow-2xs group relative"
                      >
                        {/* Header: Deal Badge + Name + Price + Delete */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge
                                variant="outline"
                                className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider gap-0.5 shrink-0"
                              >
                                <Gift className="h-2.5 w-2.5" /> Deal
                              </Badge>
                              {discount > 0 && (
                                <span className="text-[9px] font-bold text-success bg-success/10 px-1.5 py-0 rounded border border-success/20">
                                  Save {currency} {Math.round(discount).toLocaleString()}
                                </span>
                              )}
                            </div>
                            <h4 className="font-bold text-xs text-foreground break-words leading-snug pt-0.5">
                              {row.dealName}
                            </h4>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="text-right">
                              <span className="font-bold text-xs text-foreground font-mono">
                                {currency} {Math.round(netTotal).toLocaleString()}
                              </span>
                              {gross > netTotal && (
                                <span className="block text-[10px] text-muted-foreground line-through font-mono">
                                  {currency} {Math.round(gross).toLocaleString()}
                                </span>
                              )}
                            </div>
                            <button
                              onClick={() => removeDealGroup(row.dealLineId)}
                              className="h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                              title="Remove Deal"
                              aria-label="Remove Deal"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Included Items Details */}
                        <div className="bg-background/80 dark:bg-background/50 rounded-lg p-2 border border-border/50 space-y-1">
                          <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">
                            Included Items ({row.items.reduce((s, i) => s + i.qty, 0)})
                          </div>
                          <ul className="space-y-0.5 text-[11px] text-foreground/90 font-medium">
                            {row.items.map((i, itemIdx) => (
                              <li key={itemIdx} className="flex items-start gap-1.5 leading-tight">
                                <span className="text-primary font-bold font-mono text-[10px] shrink-0 mt-0.5">
                                  {i.qty}x
                                </span>
                                <span className="break-words min-w-0 flex-1">{i.name}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    );
                  }

                  const item = row.item;
                  const lineGross = item.price * item.qty;
                  const lineNet = lineGross - (item.discount || 0);

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-border/70 bg-card p-2.5 sm:p-3 space-y-2 hover:border-border transition-all shadow-2xs group"
                    >
                      {/* Top Row: Name + Line Total + Remove */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <h4 className="font-semibold text-xs text-foreground break-words leading-snug">
                            {item.name}
                          </h4>
                          {item.modifiers && item.modifiers.length > 0 && (
                            <p className="text-[10px] text-muted-foreground/90 font-medium break-words leading-tight">
                              {item.modifiers.join(" • ")}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="text-right">
                            <span className="font-bold text-xs text-foreground font-mono">
                              {currency} {Math.round(lineNet).toLocaleString()}
                            </span>
                            {item.discount && item.discount > 0 && (
                              <span className="block text-[10px] text-destructive font-mono">
                                -{currency} {Math.round(item.discount).toLocaleString()}
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => removeCartItem(item.id)}
                            className="h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                            title="Remove Item"
                            aria-label="Remove Item"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Bottom Controls Bar: Qty Stepper & Unit Price. A free reward is always one, at Rs. 0. */}
                      {!item.rewardId && <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40 text-xs">
                        <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border/50 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-md hover:bg-background shadow-xs text-foreground"
                            onClick={() => updateQty(item.id, -1)}
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span className="w-7 text-center font-bold text-sm font-mono">
                            {item.qty}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-md hover:bg-background shadow-xs text-foreground"
                            onClick={() => updateQty(item.id, 1)}
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>

                        <span className="text-[11px] text-muted-foreground font-mono">
                          {currency} {Math.round(item.price).toLocaleString()} ea
                        </span>
                      </div>}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Confirm order footer */}
          <div className="border-t border-border/60 pt-3 space-y-2.5 shrink-0">
            {dealDiscount > 0 && dealPreview && (
              <>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-mono text-muted-foreground">{currency} {Math.round(cartTotal).toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center text-xs text-success font-semibold">
                  <span className="flex items-center gap-1 min-w-0">
                    <Tag className="h-3 w-3 shrink-0" />
                    <span className="truncate">{dealPreview.code ? `${dealPreview.dealName} (${dealPreview.code})` : dealPreview.dealName}</span>
                  </span>
                  <span className="font-mono shrink-0">-{currency} {Math.round(dealDiscount).toLocaleString()}</span>
                </div>
              </>
            )}
            {dealPreviewUnavailableOffline && (
              <div className="text-[11px] text-muted-foreground italic">
                Promo/Min-Spend discount unavailable offline
              </div>
            )}
            {pointsDiscount > 0 && (
              <div className="flex justify-between items-center text-xs text-success font-semibold">
                <span className="flex items-center gap-1 min-w-0"><Coins className="h-3 w-3 shrink-0" />{usedPoints.toLocaleString()} points</span>
                <span className="font-mono shrink-0">-{currency} {pointsDiscount.toLocaleString()}</span>
              </div>
            )}
            {loyalty?.enabled && selectedCustomerId && (
              <div className="rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{loyalty.tier}</span>
                  <span className="text-muted-foreground">{loyalty.availablePoints.toLocaleString()} points</span>
                </div>
                {cartHasLineDeal ? (
                  <p className="text-muted-foreground">Points cannot be used on an order that has a deal.</p>
                ) : rewardLine ? (
                  <p className="font-medium text-success">Free reward added for {rewardLine.rewardPoints?.toLocaleString()} points. No other discount applies.</p>
                ) : maxPoints > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <Button type="button" variant="outline" size="icon" className="h-10 w-10" aria-label="Use 100 fewer points" disabled={usedPoints <= 0} onClick={() => setRedeemPoints(Math.max(0, usedPoints - 100))}><Minus className="h-3.5 w-3.5" /></Button>
                    <span className="min-w-0 flex-1 text-center font-medium">{usedPoints > 0 ? `Using ${usedPoints.toLocaleString()} (-${currency} ${pointsDiscount.toLocaleString()})` : "Use points"}</span>
                    <Button type="button" variant="outline" size="icon" className="h-10 w-10" aria-label="Use 100 more points" disabled={usedPoints >= maxPoints} onClick={() => setRedeemPoints(Math.min(maxPoints, usedPoints + 100))}><Plus className="h-3.5 w-3.5" /></Button>
                    <Button type="button" variant="outline" size="sm" className="h-10" disabled={usedPoints >= maxPoints} onClick={() => setRedeemPoints(maxPoints)}>Max</Button>
                  </div>
                ) : (
                  <p className="text-muted-foreground">{loyalty.nextTier ? `${loyalty.nextTier.pointsToGo.toLocaleString()} more points to ${loyalty.nextTier.name}. ` : ""}Points can be used from {loyalty.minRedeemPoints}.</p>
                )}
                {!rewardLine && !cartHasLineDeal && cartTotal > 0 && isOnline() && (loyalty.rewards ?? []).some((r) => r.points <= loyalty.availablePoints) && (
                  <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-1.5">
                    {loyalty.rewards.filter((r) => r.points <= loyalty.availablePoints).map((r) => (
                      <Button key={r.id} type="button" variant="outline" size="sm" className="h-10 max-w-full gap-1 text-xs transition-transform duration-150 motion-safe:active:scale-95 motion-safe:animate-in motion-safe:fade-in" onClick={() => addReward(r)}>
                        <Gift className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate">Free {r.name}</span><span className="shrink-0 text-muted-foreground">{r.points.toLocaleString()}</span>
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {cartTotal > 0 && taxRate > 0 && (
              <div className="flex justify-between items-center text-xs text-muted-foreground">
                <span>Tax ({taxRate}%)</span>
                <span className="font-mono">{currency} {Math.round(Math.max(0, cartTotal - dealDiscount - pointsDiscount) * (taxRate / 100)).toLocaleString()}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-xs">
              <span className="text-muted-foreground font-semibold">Total Amount</span>
              <span className="text-base font-semibold text-primary font-mono">{currency} {(() => { const base = Math.max(0, cartTotal - dealDiscount - pointsDiscount); return (base + Math.round(base * (taxRate / 100))).toLocaleString(); })()}</span>
            </div>
            <Button
              onClick={handlePlaceOrderClick}
              disabled={placingOrder || cartItems.length === 0}
              className="gradient-primary text-primary-foreground font-bold h-10 w-full flex items-center justify-center gap-2 rounded-xl shadow-md text-xs"
            >
              {placingOrder ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <><Check className="h-4 w-4" /> Place Order</>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* ── RIGHT COLUMN: Actions/Stats Top Bar, Floor Map / Ordering Menu ── */}
      <div className="flex-1 flex flex-col min-w-0 h-full gap-3 overflow-hidden">
        
        {/* Top Actions & Stats Cards Row (Floor Plan mode only) */}
        {!isOrderingMode && (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2.5 w-full shrink-0">
            {[
              { key: "my_collection", count: `${currency} ${(myActiveCash?.totalExpected || 0).toLocaleString()}`, label: "My Collection", color: "text-success", bg: "bg-success/10", border: "border-success/30", Icon: Wallet },
              { key: "available",     count: stats.available,                              label: "Available",          color: "text-success",  bg: "bg-success/10",  border: "border-success/30",  Icon: CircleDot },
              { key: "occupied",      count: stats.occupied,                               label: "Occupied",           color: "text-primary",   bg: "bg-primary/10",   border: "border-primary/30",   Icon: Users },
              { key: "capacity_pax",  count: `${totalFloorCapacity} / ${totalOccupiedPax}`, label: "Total / Seated Pax", color: "text-info",     bg: "bg-info/10",     border: "border-info/30",     Icon: UserCheck },
              { key: "reservations",  count: todayReservationsCount,                       label: "Today Reservations", color: "text-warning",  bg: "bg-warning/10",  border: "border-warning/30",  Icon: BookOpen },
            ].map(({ key, count, label, color, bg, border, Icon }) => {
              const isActive = statusFilter === key;
              return (
                <Card
                  key={key}
                  onClick={() => {
                    if (key === "my_collection") {
                      setShowMyCollectionDialog(true);
                      return;
                    }
                    if (key === "reservations") {
                      setShowTodayReservationsDialog(true);
                      return;
                    }
                    if (key === "capacity_pax") {
                      return;
                    }
                    setStatusFilter(prev => prev === key ? "all" : (key as any));
                  }}
                  className={cn(
                    "border bg-card rounded-xl shadow-xs cursor-pointer transition-all duration-200 hover:scale-[1.02] select-none",
                    isActive ? `ring-2 ring-primary ${border}` : "border-border hover:border-muted-foreground/40"
                  )}
                >
                  <CardContent className="p-2.5 flex items-center gap-2.5">
                    <div className={cn("h-7 w-7 rounded-lg flex items-center justify-center shrink-0", bg)}>
                      <Icon className={cn("h-3.5 w-3.5", color)} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-base lg:text-lg font-bold tracking-tight leading-none truncate", color)}>{count}</p>
                      <p className="text-[10px] text-muted-foreground font-semibold truncate mt-0.5">{label}</p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* ── Self-Order Pending Requests Card ── */}
        {!isOrderingMode && pendingSelfOrders.length > 0 && (
          <div className="bg-muted/40 border border-warning/30 rounded-2xl p-3.5 shadow-xl space-y-3 animate-fadeInUp shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-xl bg-warning/20 text-warning flex items-center justify-center font-bold shadow-xs animate-bounce">
                  <Bell className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground text-sm leading-tight flex items-center gap-2">
                    Self-Order Customer Requests
                    <span className="bg-warning text-warning-foreground font-semibold text-[10px] px-2 py-0.5 rounded-full shadow-xs">
                      {pendingSelfOrders.length} New
                    </span>
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Orders placed directly by table guests — approve to send to kitchen
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {pendingSelfOrders.map((order) => (
                <div
                  key={order.id}
                  className="bg-card rounded-xl p-3 border border-border/80 hover:border-warning/40 transition-all shadow-xs flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-xs px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                          Table {order.tableNumber}
                        </span>
                        {order.guestCount && (
                          <span className="text-[10px] font-semibold text-muted-foreground px-1.5 py-0.5 rounded-md bg-secondary border border-border/40">
                            {order.guestCount} Pax
                          </span>
                        )}
                      </div>
                      <span className="font-semibold text-primary text-sm">
                        {currency} {order.total.toLocaleString()}
                      </span>
                    </div>

                    <div className="text-xs space-y-0.5">
                      <p className="font-bold text-foreground flex items-center gap-1 text-[11px]">
                        <User className="h-3 w-3 text-muted-foreground" />
                        {order.customerName || "Table Guest"}
                        {order.phone && (
                          <span className="font-normal text-muted-foreground ml-1">({order.phone})</span>
                        )}
                      </p>
                    </div>

                    {/* Items Chip Breakdown */}
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {order.items.map((i, iIdx) => (
                        <span
                          key={i.id || iIdx}
                          className="bg-muted text-foreground font-semibold px-1.5 py-0.5 rounded text-[10px] border border-border/50"
                        >
                          {i.qty}x {i.name}
                        </span>
                      ))}
                    </div>

                    {/* Special Instructions Note if present */}
                    {((order as any).specialInstructions || order.futureNotes) && (
                      <div className="text-[10px] bg-warning/10 text-warning p-1.5 rounded-lg font-medium border border-warning/20 flex items-start gap-1">
                        <FileText className="h-3 w-3 shrink-0 mt-0.5" />
                        <span><span className="font-bold">Note:</span> {(order as any).specialInstructions || order.futureNotes}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1.5 border-t border-border/50">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 border-destructive/30 text-destructive hover:bg-destructive/10 text-xs rounded-xl h-10 font-semibold"
                      disabled={rejectingId === order.id || acceptingId === order.id}
                      onClick={() => rejectSelfOrder(order)}
                    >
                      {rejectingId === order.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Decline"
                      )}
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1 gradient-primary text-primary-foreground text-xs font-bold rounded-xl h-10 shadow-md shadow-primary/20 hover:opacity-95"
                      disabled={acceptingId === order.id || rejectingId === order.id}
                      onClick={() => acceptSelfOrder(order)}
                    >
                      {acceptingId === order.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5 mr-1" /> Accept Order
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Floor Map View OR Menu Ordering View ── */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col">
          {!isOrderingMode ? (
            /* State A: Floor Map view */
            <div className="space-y-3 flex-1 flex flex-col">
              {/* Floor Filter Bar */}
              {floorsList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pb-1 px-1 select-none shrink-0">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider mr-1 shrink-0">Floor:</span>
                  <button
                    onClick={() => setFloorFilter("all")}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0 border",
                      floorFilter === "all"
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-card border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    All Floors
                  </button>
                  {floorsList.map((fl) => (
                    <button
                      key={fl}
                      onClick={() => setFloorFilter(fl)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0 border",
                        floorFilter === fl
                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                          : "bg-card border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {fl}
                    </button>
                  ))}
                </div>
              )}

              {/* Table Grid */}
              {filteredTables.length === 0 ? (
                <Card className="rounded-xl border-dashed">
                  <CardContent className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
                    <UtensilsCrossed className="h-10 w-10 opacity-30" />
                    <p className="text-sm font-medium">No tables found</p>
                    <p className="text-xs">Try clearing the status filter or configure tables in Tables</p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-2.5 sm:gap-3.5 pt-0.5 pb-6">
                  {filteredTables.map((t) => {
                    const tNum    = Number(t.number);
                    const status  = getTableStatus(tNum);
                    const tOrders = getTableOrders(tNum);
                    
                    const oldest = tOrders.length > 0 
                      ? tOrders[tOrders.length - 1].createdAt 
                      : (() => {
                          if (!t.currentOrderId) return null;
                          const parts = t.currentOrderId.split(":");
                          const ts = Number(parts[0]);
                          return !isNaN(ts) ? new Date(ts).toISOString() : null;
                        })();

                    const isOccupiedState = status === "occupied" || status === "bill-requested" || tOrders.length > 0;
                    const isTablePaid = tOrders.length > 0 && !tOrders.some(isOrderUnpaid);

                    const hasFoodReady = isOccupiedState && tOrders.length > 0 && tOrders.some(
                      (o) => o.status === "ready" || o.kitchenStatus === "ready" || (o.items && o.items.some((i: any) => i.status === "ready" || i.kitchenStatus === "ready"))
                    );

                    // Table-status mapping (same as statusConfig): available=success, occupied=accent,
                    // bill-requested=destructive, reserved=warning, maintenance=muted.
                    const statusDotColor =
                      status === "bill-requested" ? "bg-destructive animate-ping shadow-[0_0_8px_hsl(var(--destructive)/0.8)]" :
                      isTablePaid ? "bg-success shadow-[0_0_8px_hsl(var(--success)/0.6)]" :
                      status === "available" ? "bg-success shadow-[0_0_8px_hsl(var(--success)/0.6)]" :
                      status === "occupied" ? (hasFoodReady ? "bg-accent animate-ping shadow-[0_0_8px_hsl(var(--accent)/0.8)]" : "bg-accent shadow-[0_0_8px_hsl(var(--accent)/0.6)]") :
                      status === "maintenance" ? "bg-muted-foreground" :
                      "bg-warning shadow-[0_0_8px_hsl(var(--warning)/0.6)]";

                    const cardStatusClass =
                      status === "bill-requested"
                        ? "border-destructive/80 bg-destructive/10 hover:border-destructive animate-pulse ring-2 ring-destructive/40 shadow-[0_0_16px_hsl(var(--destructive)/0.4)]"
                        : isTablePaid
                        ? "border-success/50 bg-success/[0.04] hover:border-success/80 ring-1 ring-success/30 shadow-[0_0_12px_hsl(var(--success)/0.15)]"
                        : isOccupiedState
                        ? cn(
                            "border-primary/40 bg-accent/[0.04] hover:border-accent/80",
                            hasFoodReady && "animate-pulse ring-2 ring-accent/80 shadow-[0_0_18px_hsl(var(--accent)/0.4)]"
                          )
                        : status === "reserved"
                        ? "border-warning/40 bg-warning/[0.04] hover:border-warning/80"
                        : status === "maintenance"
                        ? "border-border bg-muted/30 hover:border-muted-foreground/50"
                        : "border-success/40 bg-success/[0.04] hover:border-success/80";

                    const elapsedStr = isOccupiedState && oldest ? getElapsed(oldest) : "";

                    // Find the primary active order for this table card
                    const latestOrder = tOrders.find(o => o.status === "preparing") 
                      || tOrders.find(o => o.status === "ready")
                      || tOrders.find(o => o.status === "pending")
                      || tOrders[0];

                    const maxCookingTime = latestOrder ? latestOrder.items.reduce((max, item) => Math.max(max, item.cookingTime || 0), 0) : 0;
                    const cookLimitMinutes = maxCookingTime > 0 ? maxCookingTime : 15;

                    const elapsedMs = latestOrder ? clock.getTime() - new Date(latestOrder.createdAt).getTime() : 0;
                    const elapsedSec = Math.floor(elapsedMs / 1000);
                    const elapsedFormatted = elapsedSec < 60 ? `${elapsedSec}s` : `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`;

                    const prepStart = latestOrder && latestOrder.status === "preparing" && latestOrder.updatedAt 
                      ? new Date(latestOrder.updatedAt).getTime() 
                      : (latestOrder ? new Date(latestOrder.createdAt).getTime() : 0);
                    const elapsedPrepMs = clock.getTime() - prepStart;
                    const elapsedPrepSec = Math.floor(elapsedPrepMs / 1000);
                    const remainingSec = Math.max(0, cookLimitMinutes * 60 - elapsedPrepSec);
                    const countdownText = remainingSec === 0 ? "Overdue" : `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, "0")} left`;

                    return (
                      <div key={t.id} className="p-0.5">
                        <Card
                          onClick={() => handleTableClick(t)}
                          className={cn(
                            "shadow-md bg-card border rounded-2xl flex flex-col justify-between p-3 min-h-[160px] w-full cursor-pointer transition-all duration-300 relative hover:scale-[1.02]",
                            cardStatusClass,
                            selectedTableId === t.id && "ring-2 ring-primary ring-offset-2 ring-offset-background shadow-lg border-primary"
                          )}
                        >
                          {/* Top Bar: Table Label, Status Dot & Capacity/Pax Pill / Print Button */}
                          <div className="flex items-center justify-between w-full select-none shrink-0">
                            <div className="flex items-center gap-2">
                              <span className={cn(
                                "h-2.5 w-2.5 rounded-full shrink-0",
                                statusDotColor
                              )} />
                              <span className="text-sm font-bold uppercase tracking-wider text-foreground">TABLE {t.number}</span>
                            </div>

                            {status === "bill-requested" ? (
                              <Badge className="bg-destructive text-destructive-foreground font-semibold text-[10px] animate-pulse gap-1 px-2 py-0.5 shadow-xs border-none">
                                <Receipt className="h-3 w-3" /> Bill Req.
                              </Badge>
                            ) : isTablePaid ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-9 w-9 rounded-lg text-success hover:text-success hover:bg-success/20 bg-success/10 border border-success/30 transition-all p-0 shadow-2xs cursor-pointer"
                                  title="Print Slip (Receipt / Bill)"
                                  aria-label="Print Slip (Receipt / Bill)"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openTableSlipFor(t, tOrders);
                                  }}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </Button>
                                <div className="flex items-center gap-1 text-[10px] font-bold text-success bg-success/10 px-2 py-0.5 rounded-full border border-success/20">
                                  <Users className="h-3 w-3 text-success shrink-0" />
                                  <span>{getGuestsCount(t)} Pax</span>
                                </div>
                              </div>
                            ) : isOccupiedState ? (
                              <div className="flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                                <Users className="h-3 w-3 text-primary shrink-0" />
                                <span>{getGuestsCount(t)} Pax</span>
                              </div>
                            ) : status === "reserved" ? (
                              <div className="flex items-center gap-1 text-[10px] font-bold text-warning bg-warning/10 px-2 py-0.5 rounded-full border border-warning/20">
                                <BookOpen className="h-3 w-3 text-warning shrink-0" />
                                <span>Reserved</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 text-[10px] font-semibold text-success bg-success/10 px-2 py-0.5 rounded-full border border-success/20">
                                <Users className="h-3 w-3 text-success shrink-0" />
                                <span>{t.capacity} Seats</span>
                              </div>
                            )}
                          </div>

                          {/* Middle Section: Live Order Status Card */}
                          <div className="flex-1 flex flex-col justify-center my-1.5 w-full select-none">
                            {isOccupiedState && latestOrder ? (
                              <div className="space-y-1.5 w-full">
                                <div className="bg-muted/50 rounded-xl p-2.5 border border-border shadow-2xs space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-bold text-xs text-foreground tracking-tight">Order #{latestOrder.orderNumber}</span>
                                    <Badge variant="outline" className={cn(
                                      "text-[9px] px-1.5 py-0.2 rounded-md font-semibold uppercase",
                                      statusTone(latestOrder.status).badge,
                                      latestOrder.status === "ready" && "animate-pulse",
                                      latestOrder.status === "completed" && "font-bold",
                                    )}>
                                      {latestOrder.status === "completed" ? "SERVED" : latestOrder.status}
                                    </Badge>
                                  </div>

                                  {latestOrder.status === "pending" && (
                                    <div className="flex justify-between items-center text-[10px] text-muted-foreground">
                                      <span>Wait Time:</span>
                                      <span className="font-semibold text-foreground font-mono">{elapsedFormatted}</span>
                                    </div>
                                  )}

                                  {latestOrder.status === "preparing" && (
                                    <div className="flex justify-between items-center text-[10px] text-muted-foreground">
                                      <span>Remaining:</span>
                                      <span className={cn("font-bold font-mono", remainingSec < 120 ? "text-destructive" : "text-success")}>
                                        {countdownText}
                                      </span>
                                    </div>
                                  )}

                                  {latestOrder.status === "ready" && (
                                    <div className="flex items-center gap-1 text-[10px] font-bold text-success">
                                      <Check className="h-3 w-3" /> Ready to serve
                                    </div>
                                  )}
                                </div>

                                {elapsedStr && (
                                  <div className="flex items-center justify-between text-[10px] px-1 text-muted-foreground">
                                    <span>Time elapsed:</span>
                                    <span className="text-primary font-bold flex items-center gap-1 font-mono">
                                      <Clock className="h-3 w-3" /> {elapsedStr}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : isOccupiedState ? (
                              <div className="space-y-1.5 w-full">
                                <div className="bg-muted/50 rounded-xl p-2.5 border border-border shadow-2xs text-center">
                                  <span className="text-xs font-bold text-primary">Sitting Active</span>
                                  <p className="text-[10px] text-muted-foreground">Awaiting Order</p>
                                </div>
                                {elapsedStr && (
                                  <div className="flex items-center justify-between text-[10px] px-1 text-muted-foreground">
                                    <span>Time elapsed:</span>
                                    <span className="text-primary font-bold flex items-center gap-1 font-mono">
                                      <Clock className="h-3 w-3" /> {elapsedStr}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-col items-center justify-center py-2 text-center text-muted-foreground select-none">
                                <div className="h-7 w-7 rounded-full bg-success/10 border border-success/20 flex items-center justify-center text-success mb-1">
                                  <UtensilsCrossed className="h-3.5 w-3.5" />
                                </div>
                                <span className="text-xs font-bold text-success">Available</span>
                                <span className="text-[10px] text-muted-foreground">Ready for seating</span>
                              </div>
                            )}
                          </div>

                          {/* Bottom Bar: Floor Name and Status Badge */}
                          <div className="flex items-center justify-between w-full pt-1.5 shrink-0 select-none border-t border-border text-xs">
                            <span className="text-muted-foreground font-semibold truncate text-[11px]" title={t.floor || "Ground Floor"}>
                              {t.floor || "Ground Floor"}
                            </span>
                            <span className={cn(
                              "text-[10px] font-bold uppercase tracking-wider flex items-center gap-1",
                              status === "bill-requested" ? "text-destructive" :
                              isTablePaid ? "text-success font-semibold" :
                              isOccupiedState ? "text-primary" :
                              status === "reserved" ? "text-warning" :
                              "text-success"
                            )}>
                              {status === "bill-requested" ? "Bill Req" :
                               isTablePaid ? <><Check className="h-3 w-3" /> Paid</> :
                               isOccupiedState ? "Occupied" :
                               status === "reserved" ? "Reserved" :
                               "Available"}
                            </span>
                          </div>
                        </Card>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* State B: Menu Ordering POS Layout */
            <div className="space-y-3 flex-1 flex flex-col min-h-0 overflow-hidden">
              
              {/* Row 1: Search + Prominent Orange Back to Floor Plan Button */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search food items..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-10 text-xs rounded-xl bg-card border-border focus:border-primary/40 focus:bg-background transition-colors text-foreground"
                  />
                </div>
                <Button
                  onClick={() => { setIsOrderingMode(false); setCartItems([]); resetExpansion(); }}
                  className="gradient-primary text-primary-foreground hover:opacity-95 font-bold h-10 px-4 rounded-xl shadow-md gap-1.5 shrink-0 text-xs transition-opacity"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to Floor Plan
                </Button>
              </div>

              {/* Row 2: Complete Categories horizontal bar with counts */}
              <div className="flex items-center gap-1.5 border-b border-border pb-2 overflow-x-auto scrollbar-none shrink-0">
                <button
                  onClick={() => { setMenuCategory("__deals__"); resetExpansion(); }}
                  className={cn(
                    "px-3 py-1.5 text-xs rounded-xl whitespace-nowrap font-medium transition-all flex items-center gap-1.5 shrink-0",
                    menuCategory === "__deals__"
                      ? "gradient-primary text-primary-foreground shadow-md font-bold"
                      : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 hover:border-muted-foreground/40"
                  )}
                >
                  <Gift className="h-3.5 w-3.5" />
                  <span>Deals</span>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.2 rounded-full font-bold",
                    menuCategory === "__deals__" ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                  )}>
                    {sellableDeals.length}
                  </span>
                </button>
                {categoryNames.map((cat) => {
                  const count = cat === "All"
                    ? menuItems.filter((i) => i.available !== false).length
                    : menuItems.filter((i) => i.available !== false && (i.category?.name === cat || (i as any).category === cat)).length;
                  return (
                    <button
                      key={cat}
                      onClick={() => { setMenuCategory(cat); resetExpansion(); }}
                      className={cn(
                        "px-3 py-1.5 text-xs rounded-xl whitespace-nowrap font-medium transition-all flex items-center gap-1.5 shrink-0",
                        menuCategory === cat
                          ? "gradient-primary text-primary-foreground shadow-md font-bold"
                          : "bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 hover:border-muted-foreground/40"
                      )}
                    >
                      <span>{cat}</span>
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.2 rounded-full font-bold",
                        menuCategory === cat ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                      )}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
              {mealChips.length > 0 && menuCategory !== "__deals__" && (
                <div className="flex items-center gap-1.5 pb-2 overflow-x-auto scrollbar-none" role="group" aria-label="Meal times">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {[{ id: null as string | null, name: "All meals", hours: null as { open: string; close: string } | null }, ...mealChips].map((m) => (
                    <button
                      key={m.id ?? "all"}
                      onClick={() => { setActiveMeal(m.id); resetExpansion(); }}
                      aria-pressed={activeMeal === m.id}
                      className={cn(
                        "px-2.5 py-1 text-[11px] rounded-lg whitespace-nowrap font-medium transition-all shrink-0 border",
                        activeMeal === m.id ? "bg-foreground text-background border-foreground font-bold" : "bg-card border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {m.name}
                      {m.hours && <span className="ml-1 font-normal opacity-75">{formatMealHours(m.hours)}</span>}
                    </button>
                  ))}
                </div>
              )}

              {/* Row 3: Menus Grid (POS Layout) */}
              <div className="flex-1 overflow-y-auto pr-1 pb-4">
                {menuCategory === "__deals__" ? (
                  sellableDeals.length === 0 ? (
                    <div className="col-span-full text-center py-12 text-muted-foreground">
                      <Gift className="h-8 w-8 mx-auto opacity-20 mb-2" />
                      <p className="text-sm">No deals are currently running</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 auto-rows-max">
                      {sellableDeals
                        .filter(deal => searchQuery === "" || deal.name.toLowerCase().includes(searchQuery.toLowerCase()))
                        .map((deal) => {
                          const badge = dealFormatBadge[deal.type];
                          const BadgeIcon = badge.icon;
                          const pricing = dealCardPricing(deal);
                          const outOfStock = isDealOutOfStock(deal);
                          return (
                            <button
                              key={deal.id}
                              disabled={outOfStock}
                              onClick={() => addDealToCart(deal)}
                              className={cn(
                                "bg-card rounded-2xl border border-border overflow-hidden hover:shadow-xl hover:border-primary/40 transition-all duration-200 text-left group relative flex flex-col justify-between hover:-translate-y-0.5 shadow-xs min-h-[290px]",
                                outOfStock && "opacity-60 hover:shadow-none hover:border-border hover:translate-y-0 cursor-not-allowed"
                              )}
                            >
                              <div className="aspect-[16/9] w-full relative overflow-hidden border-b border-border bg-muted/40">
                                {deal.image ? (
                                  <img src={deal.image} alt={deal.name} className={cn("w-full h-full object-cover group-hover:scale-105 transition-transform duration-300", outOfStock && "grayscale")} />
                                ) : (
                                  <div className="w-full h-full bg-muted/40 flex flex-col items-center justify-center relative overflow-hidden transition-all duration-300">
                                    <div className="p-2.5 rounded-full bg-primary/10 border border-primary/20 shadow-inner group-hover:scale-110 group-hover:bg-primary/20 transition-all duration-300">
                                      <Gift className="h-6 w-6 text-primary group-hover:text-primary transition-colors" />
                                    </div>
                                    <span className="absolute bottom-1.5 right-1.5 text-[9px] font-semibold tracking-wider bg-background/85 text-primary px-1.5 py-0.5 rounded-md border border-primary/25 backdrop-blur-xs shadow-xs uppercase">
                                      {deal.name.slice(0, 3)}
                                    </span>
                                  </div>
                                )}
                                <div className="absolute top-1.5 left-1.5 flex items-center gap-1 text-[9px] font-bold text-primary-foreground bg-primary/90 backdrop-blur-xs px-1.5 py-0.5 rounded-md shadow-xs">
                                  <BadgeIcon className="h-3 w-3" />
                                  {badge.label}
                                </div>
                                {outOfStock && (
                                  <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex items-center justify-center">
                                    <span className="text-[10px] font-bold text-destructive-foreground bg-destructive px-2 py-0.5 rounded-md shadow-xs">Out of Stock</span>
                                  </div>
                                )}
                              </div>

                              <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between">
                                <div className="space-y-1">
                                  <p className="text-xs font-bold text-foreground group-hover:text-primary transition-colors line-clamp-1">{deal.name}</p>
                                  {deal.description && (
                                    <p className="text-[10px] text-muted-foreground line-clamp-1">{deal.description}</p>
                                  )}
                                  {pricing.lines.length > 0 && (
                                    <div className="bg-muted/50 border border-border rounded-lg px-2 py-1.5 space-y-0.5 max-h-24 overflow-y-auto scrollbar-none">
                                      {pricing.lines.map((line, i) => (
                                        <p key={i} className="text-[10px] text-foreground/95 font-medium truncate">• {line}</p>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="mt-auto pt-2 border-t border-border flex items-end justify-between gap-1.5">
                                  <div>
                                    {pricing.regularLabel && (
                                      <span className={cn("text-[9px] text-muted-foreground font-mono block", pricing.regularStrike && "line-through")}>
                                        {pricing.regularStrike ? pricing.regularLabel : `was ${pricing.regularLabel}`}
                                      </span>
                                    )}
                                    <span className="font-mono font-semibold text-xs sm:text-sm text-primary">{pricing.priceLabel}</span>
                                  </div>
                                  {pricing.savingsPercent > 0 && (
                                    <span className="text-[9px] font-semibold text-success bg-success/10 border border-success/30 px-1.5 py-0.5 rounded shrink-0 shadow-2xs">
                                      SAVE {pricing.savingsPercent}%
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  )
                ) : filteredMenu.filter(item => searchQuery === "" || item.name.toLowerCase().includes(searchQuery.toLowerCase())).length === 0 ? (
                  <div className="col-span-full text-center py-12 text-muted-foreground">
                    <Search className="h-8 w-8 mx-auto opacity-20 mb-2" />
                    <p className="text-sm">No items found</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 auto-rows-max">
                    {filteredMenu
                      .filter(item => searchQuery === "" || item.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((item) => {
                        const hasVariants  = item.variants && item.variants.length > 0;
                        const itemMods     = resolveModifiers(item);
                        const hasModifiers = itemMods.length > 0;
                        const isExpanded   = expandedItemId === item.id;
                        const baseItemPrice = dineInPrice(item);
                        const variantsCount = item.variants?.length || 0;
                        const outOfStock = isFullyOutOfStock(item.recipes || [], (item.variants || []).map((v) => v.id), ingredientStockMap, productionStockMap);
                        const mealLabel = servingLabel(item.mealTypeIds, mealTimes);
                        const notServed = !isServedAt(item.mealTypeIds, mealTimes, pktMinuteNow());

                        return (
                          <Fragment key={item.id}>
                            <button
                              disabled={outOfStock || notServed}
                              onClick={() => addToOrder(item)}
                              className={cn(
                                "bg-card rounded-2xl border border-border p-2 hover:shadow-xl hover:border-primary/40 transition-all duration-200 text-left group relative flex flex-col justify-between hover:-translate-y-0.5 shadow-xs",
                                isExpanded && "ring-2 ring-primary border-primary bg-primary/5 shadow-md",
                                (outOfStock || notServed) && "opacity-60 hover:shadow-none hover:border-border hover:translate-y-0 cursor-not-allowed"
                              )}
                            >
                              <div className="aspect-[4/3] rounded-xl overflow-hidden mb-2 relative border border-border w-full bg-muted/40">
                                {item.image ? (
                                  <img src={item.image} alt={item.name} className={cn("w-full h-full object-cover group-hover:scale-105 transition-transform duration-300", (outOfStock || notServed) && "grayscale")} />
                                ) : (
                                  <div className="w-full h-full bg-muted/40 flex flex-col items-center justify-center relative overflow-hidden group-hover:from-card group-hover:to-primary/20 transition-colors">
                                    <Utensils className="h-8 w-8 text-primary/25 group-hover:text-primary/40 group-hover:scale-110 transition-all duration-300" />
                                    <span className="absolute bottom-1.5 right-1.5 text-[10px] font-semibold tracking-wider bg-background/80 text-primary px-1.5 py-0.5 rounded-md border border-primary/20 backdrop-blur-xs shadow-xs">
                                      {item.name.charAt(0)}
                                    </span>
                                  </div>
                                )}
                                {notServed ? (
                                  <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex flex-col items-center justify-center gap-1 px-1 text-center">
                                    <span className="text-[10px] font-bold text-destructive-foreground bg-destructive px-2 py-0.5 rounded-md shadow-xs">Not available</span>
                                    <span className="text-[9px] font-medium text-muted-foreground leading-tight">{mealLabel}</span>
                                  </div>
                                ) : outOfStock ? (
                                  <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex items-center justify-center">
                                    <span className="text-[10px] font-bold text-destructive-foreground bg-destructive px-2 py-0.5 rounded-md shadow-xs">Out of Stock</span>
                                  </div>
                                ) : variantsCount > 0 ? (
                                  <div className="absolute top-1.5 right-1.5">
                                    <span className="text-[9px] px-1.5 py-0.5 bg-background/85 backdrop-blur-xs text-foreground font-semibold rounded-md border border-border shadow-2xs">
                                      {variantsCount} Sizes
                                    </span>
                                  </div>
                                ) : null}
                              </div>

                              <div>
                                <p className="text-xs font-bold text-foreground truncate group-hover:text-primary transition-colors">{item.name}</p>
                                <div className="flex items-center justify-between mt-1">
                                  <p className="text-xs text-primary font-semibold">
                                    {hasVariants
                                      ? `${currency} ${variantDineInPrice(item.variants[0])}–${variantDineInPrice(item.variants[item.variants.length - 1])}`
                                      : `${currency} ${baseItemPrice.toLocaleString()}`}
                                  </p>
                                  {(item as any).cookingTime > 0 && (
                                    <span className="text-[9px] text-muted-foreground flex items-center gap-0.5 font-medium bg-muted/50 px-1.5 py-0.5 rounded-md">
                                      <Timer className="h-2.5 w-2.5" />{(item as any).cookingTime}m
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>

                            {/* Expanded options drawer inside the grid */}
                            {isExpanded && (
                              <div className="col-span-full bg-card border border-primary/30 rounded-2xl p-3.5 shadow-lg animate-in slide-in-from-top-2 space-y-3">
                                <div className="flex items-center gap-3 pb-2 border-b border-border">
                                  {item.image ? (
                                    <img src={item.image} alt={item.name} className="h-12 w-12 rounded-xl object-cover" />
                                  ) : (
                                    <div className="h-12 w-12 rounded-xl gradient-primary flex items-center justify-center text-primary-foreground font-bold">{item.name.charAt(0)}</div>
                                  )}
                                  <div>
                                    <p className="font-bold text-sm text-foreground">{item.name}</p>
                                    <p className="text-primary font-semibold text-sm">
                                      {currency} {((selectedVariant ? selectedVariant.price : baseItemPrice) + Object.entries(selectedModifierQtys).reduce((s, [mId, q]) => {
                                        const m = itemMods.find((x: any) => x.id === mId || x.modifierId === mId);
                                        return s + (resolveModifierPrice(m, selectedVariant?.id) * q);
                                      }, 0)).toLocaleString()}
                                    </p>
                                  </div>
                                </div>

                                {hasVariants && (
                                  <div>
                                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide mb-1.5">Choose Size</p>
                                    <div className="flex gap-2 flex-wrap">
                                      {item.variants.map((v) => {
                                        const vPrice = variantDineInPrice(v);
                                        const vAvail = calculateFoodAvailability(item.recipes || [], v.id, ingredientStockMap, productionStockMap);
                                        const vOutOfStock = vAvail.isRestricted && vAvail.availableQuantity === 0;
                                        return (
                                          <button
                                            key={v.id}
                                            disabled={vOutOfStock}
                                            onClick={() => setSelectedVariant(selectedVariant?.id === v.id ? null : { id: v.id, name: v.name, price: vPrice })}
                                            className={cn(
                                              "px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1",
                                              vOutOfStock
                                                ? "opacity-50 cursor-not-allowed line-through bg-muted/40 border-border text-muted-foreground"
                                                : selectedVariant?.id === v.id
                                                ? "gradient-primary text-primary-foreground border-transparent shadow-sm font-bold"
                                                : "bg-card border-border text-foreground hover:border-muted-foreground/40"
                                            )}
                                          >
                                            <span>{v.name}</span>
                                            <span className="opacity-80">· {currency} {vPrice.toLocaleString()}</span>
                                            {vOutOfStock && <span className="ml-1 text-destructive no-underline">(Out of Stock)</span>}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {hasModifiers && (
                                  <div>
                                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide mb-1.5">Extras & Addons</p>
                                    <div className="flex gap-2 flex-wrap">
                                      {itemMods.map((mod) => {
                                        const modId = mod.id || (mod as any).modifierId;
                                        const qty = selectedModifierQtys[modId] || 0;
                                        const isSelected = qty > 0;
                                        const unitPrice = resolveModifierPrice(mod, selectedVariant?.id);
                                        return (
                                          <div
                                            key={modId}
                                            className={cn(
                                              "flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs border transition-all select-none",
                                              isSelected
                                                ? "bg-primary/10 border-primary/50 text-primary font-bold ring-1 ring-primary/40"
                                                : "bg-card border-border text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground"
                                            )}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => setSelectedModifierQtys((prev) => {
                                                const curr = prev[modId] || 0;
                                                if (curr > 0) {
                                                  const { [modId]: _, ...rest } = prev;
                                                  return rest;
                                                }
                                                return { ...prev, [modId]: 1 };
                                              })}
                                              className="flex items-center gap-1 cursor-pointer"
                                            >
                                              <span>{mod.name}</span>
                                              {unitPrice > 0 ? (
                                                <span className="font-normal opacity-80">+{currency}{unitPrice}</span>
                                              ) : (
                                                <span className="text-[10px] opacity-60">Free</span>
                                              )}
                                            </button>

                                            {isSelected && (
                                              <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-primary/30">
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedModifierQtys((prev) => {
                                                      const curr = prev[modId] || 1;
                                                      if (curr <= 1) {
                                                        const { [modId]: _, ...rest } = prev;
                                                        return rest;
                                                      }
                                                      return { ...prev, [modId]: curr - 1 };
                                                    });
                                                  }}
                                                  className="h-9 w-9 rounded-lg bg-primary/20 hover:bg-primary/30 flex items-center justify-center text-primary font-bold text-sm"
                                                  aria-label={`Decrease ${mod.name} quantity`}
                                                >
                                                  <Minus className="h-4 w-4" />
                                                </button>
                                                <span className="w-5 text-center font-bold text-xs">{qty}</span>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedModifierQtys((prev) => ({
                                                      ...prev,
                                                      [modId]: (prev[modId] || 0) + 1,
                                                    }));
                                                  }}
                                                  className="h-9 w-9 rounded-lg bg-primary/20 hover:bg-primary/30 flex items-center justify-center text-primary font-bold text-sm"
                                                  aria-label={`Increase ${mod.name} quantity`}
                                                >
                                                  <Plus className="h-4 w-4" />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                <div className="flex gap-2 pt-1">
                                  <Button
                                    size="sm"
                                    className="flex-1 gradient-primary text-primary-foreground h-9 text-xs font-bold rounded-xl shadow-md"
                                    onClick={() => confirmAddWithOptions(item)}
                                  >
                                    <Plus className="h-3.5 w-3.5 mr-1" /> Add to Cart
                                  </Button>
                                  {hasModifiers && (
                                    <Button size="sm" variant="outline" className="h-9 text-xs rounded-xl border-border bg-card font-semibold" onClick={() => addWithoutExtras(item)}>
                                      No Extras
                                    </Button>
                                  )}
                                </div>
                              </div>
                            )}
                          </Fragment>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Customizable (option_combo) Deal — choice group picker */}
      <Dialog open={showDealCustomize} onOpenChange={(open) => { setShowDealCustomize(open); if (!open) { setCustomizingDeal(null); setCustomizingDealLineId(null); } }}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary shrink-0" />
              <span>{customizingDeal?.name}</span>
            </DialogTitle>
            <DialogDescription>Pick an item for each step below, then add the deal to the order.</DialogDescription>
          </DialogHeader>
          {customizingDeal && (
            <div className="space-y-5">
              {customizeGroups.map((g, idx) => {
                const selected = dealGroupSelections[g.id] || [];
                const need = g.minSelections === g.maxSelections ? `${g.minSelections}` : `${g.minSelections}-${g.maxSelections}`;
                return (
                  <div key={g.id} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="h-5 w-5 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">{idx + 1}</span>
                      <p className="text-sm font-bold text-foreground">{g.label}</p>
                      <span className="text-[11px] text-muted-foreground font-medium ml-auto shrink-0">Pick {need}</span>
                    </div>
                    <div className="space-y-1.5">
                      {g.options.map((o) => {
                        const key = dealOptionKey(o.menuItemId, o.variantId);
                        const menuItem: any = menuItems.find((m) => m.id === o.menuItemId);
                        const variant = o.variantId ? menuItem?.variants?.find((v: any) => v.id === o.variantId) : undefined;
                        const isChecked = selected.includes(key);
                        const optionOutOfStock = isMenuItemOutOfStock(o.menuItemId, o.variantId);
                        return (
                          <button
                            key={key}
                            disabled={optionOutOfStock}
                            onClick={() => toggleDealOption(g.id, key, g.maxSelections)}
                            className={cn(
                              "w-full flex items-start gap-3 p-3 rounded-xl border text-left text-sm transition-colors",
                              optionOutOfStock
                                ? "opacity-50 cursor-not-allowed border-border bg-muted/30"
                                : isChecked ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 hover:bg-muted/30"
                            )}
                          >
                            <Checkbox checked={isChecked} disabled={optionOutOfStock} className="mt-0.5 shrink-0 pointer-events-none" />
                            <div className="min-w-0 space-y-1">
                              <p className={cn("leading-snug break-words", isChecked && !optionOutOfStock ? "font-semibold text-primary" : "font-medium text-foreground")}>
                                {menuItem?.name || "Item"}{variant ? ` (${variant.name})` : ""}
                              </p>
                              {optionOutOfStock && (
                                <span className="inline-block text-[10px] font-semibold text-destructive bg-destructive/10 px-1.5 py-0.5 rounded">Out of Stock</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDealCustomize(false)}>Cancel</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={confirmDealCustomize}>Add to Cart</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* % Discount Deal — eligible item picker */}
      <Dialog open={showDealItemPicker} onOpenChange={(open) => { setShowDealItemPicker(open); if (!open) setPickingDeal(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{pickingDeal?.name}</DialogTitle>
            <DialogDescription>Pick which item this {pickingDeal ? itemDealLabel(pickingDeal, pickingDeal.discountPercent ?? 0) : ""} discount applies to.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="wp-deal-pick-item" className="text-xs font-semibold text-foreground">Item</Label>
              <Select
                value={pickedDealItemId}
                onValueChange={(v) => { setPickedDealItemId(v); setPickedDealVariantId(null); }}
              >
                <SelectTrigger id="wp-deal-pick-item" className="h-9 text-xs"><SelectValue placeholder="Select an item" /></SelectTrigger>
                <SelectContent>
                  {eligibleDealItems.map((m: any) => {
                    const itemVariants = m.variants || [];
                    const itemOutOfStock = itemVariants.length === 0
                      ? isMenuItemOutOfStock(m.id, null)
                      : itemVariants.every((v: any) => isMenuItemOutOfStock(m.id, v.id));
                    return (
                      <SelectItem key={m.id} value={m.id} disabled={itemOutOfStock}>
                        {m.name}{itemOutOfStock && " (Out of Stock)"}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            {(() => {
              const menuItem: any = eligibleDealItems.find((m: any) => m.id === pickedDealItemId);
              const variants = menuItem?.variants || [];
              if (variants.length === 0) return null;
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="wp-deal-pick-size" className="text-xs font-semibold text-foreground">Size</Label>
                  <Select value={pickedDealVariantId || ""} onValueChange={setPickedDealVariantId}>
                    <SelectTrigger id="wp-deal-pick-size" className="h-9 text-xs"><SelectValue placeholder="Select a size" /></SelectTrigger>
                    <SelectContent>
                      {variants.map((v: any) => {
                        const variantOutOfStock = isMenuItemOutOfStock(menuItem.id, v.id);
                        return (
                          <SelectItem key={v.id} value={v.id} disabled={variantOutOfStock}>
                            {v.name}{variantOutOfStock && " (Out of Stock)"}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
              );
            })()}
            <div className="space-y-1.5">
              <Label htmlFor="wp-deal-pick-qty" className="text-xs font-semibold text-foreground">Quantity</Label>
              <Input
                id="wp-deal-pick-qty"
                type="number"
                min={1}
                value={pickedDealQty}
                onChange={(e) => setPickedDealQty(Math.max(1, Number(e.target.value) || 1))}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDealItemPicker(false)}>Cancel</Button>
            <Button className="gradient-primary text-primary-foreground" disabled={!pickedDealItemId} onClick={confirmDealItemPick}>Add to Cart</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Move Table Session Dialog ── */}
      <Dialog open={showMoveDialog} onOpenChange={setShowMoveDialog}>
        <DialogContent className="w-[90vw] max-w-[400px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-center text-lg font-bold">Move Sitting Session</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="wp-move-target-table">Target Table</Label>
              <Select value={targetMoveTableId || ""} onValueChange={setTargetMoveTableId}>
                <SelectTrigger id="wp-move-target-table" className="rounded-xl">
                  <SelectValue placeholder="Choose an available table" />
                </SelectTrigger>
                <SelectContent>
                  {tables
                    .filter(t => t.id !== selectedTableId && getTableStatus(Number(t.number)) === "available")
                    .map(t => (
                      <SelectItem key={t.id} value={t.id}>
                        Table {t.number} ({t.floor || "Main Hall"}, {t.capacity} Seats)
                      </SelectItem>
                    ))
                  }
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="flex gap-2">
            <Button variant="outline" onClick={() => setShowMoveDialog(false)} className="rounded-xl flex-1 border-border transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]">Cancel</Button>
            <Button 
              disabled={!targetMoveTableId || movingTable}
              onClick={() => targetMoveTableId && moveTableSession(targetMoveTableId)} 
              className="gradient-primary text-primary-foreground font-bold rounded-xl flex-1 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
            >
              {movingTable ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm Move"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* ── End Sitting confirmation (irreversible: completes paid orders + releases the table) ── */}
      <AlertDialog open={showEndSittingConfirm} onOpenChange={setShowEndSittingConfirm}>
        <AlertDialogContent className="w-[90vw] max-w-[420px] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>End sitting for Table {selectedTable?.number}?</AlertDialogTitle>
            <AlertDialogDescription>
              All paid orders at this table will be marked completed and the table will be released for the next guests.
              Every order must already be paid and ready. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex gap-2">
            <AlertDialogCancel className="rounded-xl flex-1 h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { void endSitting(); }}
              className="rounded-xl flex-1 h-10 bg-destructive text-destructive-foreground hover:bg-destructive/90 font-bold"
            >
              End Sitting
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Decline self-order dialog (replaces window.prompt) ── */}
      <Dialog open={rejectTarget !== null} onOpenChange={(open) => { if (!open) setRejectTarget(null); }}>
        <DialogContent className="w-[90vw] max-w-[420px] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Decline order{rejectTarget ? ` for Table ${rejectTarget.tableNumber}` : ""}?</DialogTitle>
            <DialogDescription>The guest will be told their order was declined. A reason is optional.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Label htmlFor="wp-decline-reason" className="text-xs font-semibold">Reason for declining (optional)</Label>
            <Textarea
              id="wp-decline-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Item unavailable"
              rows={3}
              className="rounded-xl text-sm resize-none"
            />
          </div>
          <DialogFooter className="flex gap-2">
            <Button variant="outline" onClick={() => setRejectTarget(null)} className="rounded-xl flex-1 h-10">Cancel</Button>
            <Button variant="destructive" onClick={confirmRejectSelfOrder} className="rounded-xl flex-1 h-10 font-bold">Decline</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── View Orders Dialog (POS-Aligned High-Craft Modal) ── */}
      <Dialog open={showOrdersDialog} onOpenChange={setShowOrdersDialog}>
    <DialogContent className="max-w-[95vw] sm:max-w-xl p-4 sm:p-6 gap-0 overflow-hidden rounded-3xl bg-card/95 backdrop-blur-xl border border-border/80 shadow-2xl shadow-black/40">
      {/* Modal Header */}
      <div className="flex items-center justify-between pb-3 border-b border-border/40">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-inner">
            <Eye className="h-4 w-4" />
          </div>
          <div>
            <DialogTitle className="text-base font-bold text-foreground tracking-tight">Active Table Orders</DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">Orders placed for Table {selectedTable?.number}</DialogDescription>
          </div>
        </div>
        <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 border-primary/40 text-primary bg-primary/10 rounded-full">
          Table {selectedTable?.number}{selectedTable?.floorName ? ` · ${selectedTable.floorName}` : ""}
        </Badge>
      </div>

      <div className="pt-4 space-y-3.5 max-h-[75vh] overflow-y-auto pr-0.5 scrollbar-thin">
        {activeTableOrders.map((o) => {
          const displayRows = groupOrderItemsForDisplay(o.items || []);
          const isPaid = !isOrderUnpaid(o);

          return (
            <div key={o.id} className="rounded-2xl border border-border/70 bg-muted/20 p-3.5 sm:p-4 space-y-3 shadow-2xs">
              {/* Order Card Header */}
              <div className="flex items-center justify-between pb-2.5 border-b border-border/40">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-sm text-foreground">
                      Order #{o.orderNumber}
                    </span>
                    {isPaid ? (
                      <Badge variant="outline" className="bg-success/10 text-success border border-success/20 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full">
                        Paid
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border-warning/30 text-warning bg-warning/10">
                        Unpaid
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {o.customerName && o.customerName !== "Walk-in" && ` · ${o.customerName}`}
                  </p>
                </div>

                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full shadow-2xs",
                    statusTone(o.status).badge
                  )}
                >
                  {o.status}
                </Badge>
              </div>

              {/* Grouped Items List */}
              <div className="bg-background/80 dark:bg-background/50 rounded-xl p-3 border border-border/50 space-y-2">
                {displayRows.map((row, idx) => {
                  if (row.kind === "deal") {
                    return (
                      <div key={row.dealKey || idx} className="space-y-1 pb-1.5 border-b border-border/30 last:border-0 last:pb-0">
                        <div className="flex justify-between items-center text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 pr-2">
                            <Badge variant="outline" className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider shrink-0 gap-0.5">
                              <Gift className="h-2.5 w-2.5" /> Deal
                            </Badge>
                            <span className="font-bold text-foreground truncate">{row.dealName}</span>
                          </div>
                          <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                            {currency} {Math.round(row.netTotal).toLocaleString()}
                          </span>
                        </div>
                        <ul className="space-y-0.5 pl-3 border-l-2 border-primary/20 text-[10px] text-muted-foreground font-medium">
                          {row.items.map((i, itemIdx) => (
                            <li key={itemIdx} className="flex items-center justify-between">
                              <span className="truncate pr-1">• {i.qty}x {i.name}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  }

                  const item = row.item;
                  const lineGross = Number(item.price || 0) * Number(item.qty || 1);
                  const lineNet = lineGross - Number(item.discount || 0);

                  return (
                    <div key={item.id || idx} className="space-y-0.5 pb-1 border-b border-border/30 last:border-0 last:pb-0">
                      <div className="flex justify-between items-center text-xs">
                        <div className="flex items-center gap-1.5 min-w-0 pr-2">
                          <span className="inline-flex items-center justify-center h-4 px-1 rounded bg-muted text-foreground font-mono font-bold text-[10px]">
                            {item.qty}x
                          </span>
                          <span className="font-semibold text-foreground truncate">{item.name}</span>
                        </div>
                        <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                          {currency} {Math.round(lineNet).toLocaleString()}
                        </span>
                      </div>
                      {item.modifiers && item.modifiers.length > 0 && (
                        <p className="text-[10px] text-muted-foreground/80 pl-6 truncate">
                          {item.modifiers.join(", ")}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Financials for this Order */}
              <div className="flex justify-between items-center pt-1 text-xs font-semibold">
                <span className="text-muted-foreground text-[11px]">
                  Subtotal: {currency} {Math.round(o.subtotal).toLocaleString()} · Tax: {currency} {Math.round(o.tax).toLocaleString()}
                </span>
                <span className="font-mono font-bold text-foreground">
                  Total: <span className="text-primary font-bold text-sm">{currency} {Math.round(o.total).toLocaleString()}</span>
                </span>
              </div>
            </div>
          );
        })}

        {activeTableOrders.length === 0 && (
          <div className="text-center py-10 space-y-2">
            <div className="h-12 w-12 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
              <Eye className="h-6 w-6" />
            </div>
            <p className="text-xs font-bold text-foreground">No active orders</p>
            <p className="text-[11px] text-muted-foreground">This table currently has no orders placed.</p>
          </div>
        )}
      </div>

      <DialogFooter className="pt-3 border-t border-border/40 flex sm:flex-row gap-2">
        <Button
          variant="outline"
          onClick={() => setShowOrdersDialog(false)}
          className="rounded-xl flex-1 border-border"
        >
          Close
        </Button>
        {canPayBill && (
          <Button
            onClick={() => {
              setShowOrdersDialog(false);
              const totalBill = activeTableOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
              const adv = currentAdvancePayment;
              const netDue = Math.max(0, totalBill - adv);
              setSettlePaymentMethod("Cash");
              setWaiterGivenAmount(netDue);
              setWaiterPaymentEntries([]);
              setShowPayBillDialog(true);
            }}
            className="bg-success hover:bg-success/90 text-success-foreground font-bold rounded-xl flex-1 gap-1.5 shadow-sm"
          >
            <CreditCard className="h-3.5 w-3.5" /> Pay Table Bill
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  </Dialog>

      {/* ── View Bill Receipt Preview Dialog ── */}
      <Dialog open={showBillDialog} onOpenChange={setShowBillDialog}>
        <DialogContent className="w-[90vw] max-w-[420px] rounded-2xl bg-background border border-border text-foreground">
          <DialogHeader>
            <DialogTitle className="text-center text-lg font-bold flex items-center justify-center gap-2">
              <Receipt className="h-5 w-5 text-primary" /> Invoice Preview
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-xs select-none">
            {/* Header info */}
            <div className="text-center space-y-1 py-1">
              <UtensilsCrossed className="h-7 w-7 mx-auto text-primary animate-pulse" />
              <p className="font-semibold text-base tracking-tight text-foreground">{settings.restaurantName || "OVENISTO"}</p>
              <p className="text-[11px] text-muted-foreground leading-tight">
                {settings.address || "164-J LDA AVENUE-1 Lahore"}<br/>
                Tel: {settings.phone || "0320-111 98 98"}
              </p>
            </div>

            <Separator className="bg-border" />

            {/* Session meta */}
            <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 bg-muted/50 p-3 rounded-xl border border-border text-muted-foreground">
              <div>Table: <strong className="text-foreground">#{selectedTable?.number}</strong></div>
              <div className="text-right">Server: <strong className="text-foreground">{user?.name || "Waiter"}</strong></div>
              <div>Date: <strong className="text-foreground">{new Date().toLocaleDateString()}</strong></div>
              <div className="text-right">Time: <strong className="text-foreground">{new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</strong></div>
              <div className="col-span-2 border-t border-border pt-1.5 flex justify-between items-center text-foreground font-semibold">
                <span>Customer: <strong>{selectedCustomerData?.name || activeTableOrders.find(o => o.customerName && o.customerName !== "Walk-in")?.customerName || "Walk-in"}</strong></span>
                {(selectedCustomerData?.phone || activeTableOrders.find(o => o.phone)?.phone) && (
                  <span className="text-muted-foreground font-medium">({selectedCustomerData?.phone || activeTableOrders.find(o => o.phone)?.phone})</span>
                )}
              </div>
            </div>

            <Separator className="bg-border" />

            {/* Items table */}
            <div className="border border-border rounded-xl overflow-hidden bg-muted/30 max-h-[220px] overflow-y-auto pr-0.5">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow className="hover:bg-transparent border-border">
                    <TableHead className="text-muted-foreground font-bold h-8 text-[11px] py-1">Item</TableHead>
                    <TableHead className="text-muted-foreground font-bold h-8 text-[11px] text-center w-12 py-1">Qty</TableHead>
                    <TableHead className="text-muted-foreground font-bold h-8 text-[11px] text-right w-20 py-1">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeTableOrders.flatMap((o) => o.items).map((item, idx) => {
                    const itemTotal = item.price * item.qty;
                    return (
                      <TableRow key={idx} className="hover:bg-muted/50 border-border">
                        <TableCell className="font-semibold text-foreground py-2 text-[11px]">
                          {item.name}
                          {item.modifiers && item.modifiers.length > 0 && (
                            <div className="text-[9px] text-primary/80 font-normal pl-1.5 mt-0.5">+ {item.modifiers.join(', ')}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-center font-semibold text-foreground py-2 text-[11px]">{item.qty}</TableCell>
                        <TableCell className="text-right font-semibold text-foreground py-2 text-[11px]">{currency} {itemTotal.toLocaleString()}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <Separator className="bg-border" />

            {/* Totals Summary */}
            <div className="bg-muted/50 rounded-xl p-3 border border-border space-y-1.5">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span className="font-semibold text-foreground">{currency} {activeTableOrders.reduce((s, o) => s + Number(o.subtotal), 0).toLocaleString()}</span>
              </div>
              {activeTableDiscount > 0 && (
                <div className="flex justify-between text-success font-medium">
                  <span className="truncate pr-2">{activeTableDealName ?? "Discount"}</span>
                  <span className="shrink-0">- {currency} {activeTableDiscount.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Tax ({taxRate}%)</span>
                <span className="font-semibold text-foreground">{currency} {activeTableOrders.reduce((s, o) => s + Number(o.tax), 0).toLocaleString()}</span>
              </div>
              <Separator className="bg-border my-1" />
              <div className="flex justify-between font-semibold text-sm text-foreground">
                <span>Grand Total</span>
                <span className={currentAdvancePayment > 0 ? "text-foreground font-bold" : "text-primary"}>
                  {currency} {activeTableOrders.reduce((s, o) => s + Number(o.total), 0).toLocaleString()}
                </span>
              </div>
              {currentAdvancePayment > 0 && (
                <>
                  <div className="flex justify-between items-center text-xs font-bold text-success pt-1">
                    <span>Advance Paid Credit</span>
                    <span>- {currency} {currentAdvancePayment.toLocaleString()}</span>
                  </div>
                  <Separator className="bg-border my-1" />
                  <div className="flex justify-between font-semibold text-sm text-foreground">
                    <span>Net Payable</span>
                    <span className="text-primary font-bold text-base">
                      {currency} {Math.max(0, activeTableOrders.reduce((s, o) => s + Number(o.total), 0) - currentAdvancePayment).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
            </div>

            {isSessionPaid && (
              <div className="bg-success/5 border border-success/20 rounded-xl p-3 text-center space-y-1">
                <p className="text-[10px] font-bold text-success uppercase tracking-wider">Payment Details</p>
                <p className="font-semibold text-foreground text-xs">
                  Settled via {activeTableOrders[0]?.paymentMethod || "Settle Completed"}
                </p>
              </div>
            )}

            <div className="text-center text-[10px] text-muted-foreground leading-tight pt-1">
              Thank you for dining with us!<br/>
              Powered by Ovenisto POS
            </div>
          </div>
          <DialogFooter className="flex gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowBillDialog(false)} className="rounded-xl flex-1 border-border hover:bg-muted text-muted-foreground hover:text-foreground">Close</Button>
            <Button onClick={() => { printActiveBill(); setShowBillDialog(false); }} className="gradient-primary text-primary-foreground font-bold rounded-xl flex-1 flex items-center justify-center gap-1.5 shadow-md">
              <Printer className="h-4 w-4" /> Print Receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Pay Bill Dialog (POS High-Craft Unified 2-Column Checkout Style) ── */}
      <Dialog open={showPayBillDialog} onOpenChange={setShowPayBillDialog}>
        <DialogContent className="max-w-[95vw] md:max-w-4xl lg:max-w-5xl p-4 sm:p-6 gap-0 overflow-hidden rounded-3xl bg-card/95 backdrop-blur-xl border border-border/80 shadow-2xl shadow-black/40">

          {/* Modal Header with Icon Badge */}
          <div className="flex items-center justify-between pb-3 border-b border-border/40">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-inner">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-foreground tracking-tight">Payment Checkout</DialogTitle>
                <DialogDescription className="text-[11px] text-muted-foreground">Settle Table {selectedTable?.number} billing</DialogDescription>
              </div>
            </div>
            <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 border-primary/40 text-primary bg-primary/10 rounded-full">
              Table {selectedTable?.number}{selectedTable?.floorName ? ` · ${selectedTable.floorName}` : ""}
            </Badge>
          </div>

          <div className="pt-4 max-h-[82vh] overflow-y-auto pr-0.5 grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6 items-start">

            {/* LEFT COLUMN: Order Details & Digital Receipt Card */}
            <div className="bg-muted/30 p-3.5 sm:p-4 rounded-2xl border border-border/60 space-y-3 h-full flex flex-col justify-between">
              <div className="space-y-3">
                {/* Customer Info Header */}
                <div className="flex items-center justify-between pb-2 border-b border-border/50">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-7 w-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <User className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-xs text-foreground truncate">{selectedCustomerData?.name || "Walk-in Customer"}</p>
                      {selectedCustomerData?.phone && (
                        <p className="text-[10px] text-muted-foreground font-mono truncate">{selectedCustomerData.phone}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 bg-background border-border/70">
                      Table {selectedTable?.number}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground font-mono font-medium">
                      {activeTableOrders.length} {activeTableOrders.length === 1 ? "order" : "orders"}
                    </span>
                  </div>
                </div>

                {/* Items List - Grouped with Deals & Combos support */}
                {(() => {
                  const allItems = activeTableOrders.flatMap(o => (o.items || []).map(item => ({ ...item, orderNum: o.orderNumber })));
                  if (allItems.length === 0) return null;
                  const displayRows = groupOrderItemsForDisplay(allItems);

                  return (
                    <div className="bg-background/80 dark:bg-background/50 rounded-xl p-3 border border-border/50 space-y-2.5 max-h-56 md:max-h-[300px] overflow-y-auto scrollbar-thin">
                      {displayRows.map((row, idx) => {
                        if (row.kind === "deal") {
                          return (
                            <div key={row.dealKey || idx} className="space-y-1 pb-2 border-b border-border/30 last:border-0 last:pb-0">
                              <div className="flex justify-between items-center text-xs">
                                <div className="flex items-center gap-1.5 min-w-0 pr-2">
                                  <Badge variant="outline" className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider shrink-0 gap-0.5">
                                    <Gift className="h-2.5 w-2.5" /> Deal
                                  </Badge>
                                  <span className="font-bold text-foreground truncate">{row.dealName}</span>
                                </div>
                                <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                                  {currency} {Math.round(row.netTotal).toLocaleString()}
                                </span>
                              </div>
                              <ul className="space-y-0.5 pl-3 border-l-2 border-primary/20 text-[10px] text-muted-foreground font-medium">
                                {row.items.map((i, itemIdx) => (
                                  <li key={itemIdx} className="flex items-center justify-between">
                                    <span className="truncate pr-1">• {i.qty}x {i.name}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        }

                        const item = row.item;
                        const lineGross = Number(item.price || 0) * Number(item.qty || 1);
                        const lineNet = lineGross - Number(item.discount || 0);

                        return (
                          <div key={item.id || idx} className="space-y-0.5 pb-1.5 border-b border-border/30 last:border-0 last:pb-0">
                            <div className="flex justify-between items-center text-xs">
                              <div className="flex items-center gap-1.5 min-w-0 pr-2">
                                <span className="inline-flex items-center justify-center h-4 px-1 rounded bg-muted text-foreground font-mono font-bold text-[10px]">
                                  {item.qty}x
                                </span>
                                <span className="font-semibold text-foreground truncate">{item.name}</span>
                              </div>
                              <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                                {currency} {Math.round(lineNet).toLocaleString()}
                              </span>
                            </div>
                            {item.modifiers && item.modifiers.length > 0 && (
                              <p className="text-[10px] text-muted-foreground/80 pl-6 truncate">
                                {item.modifiers.join(", ")}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Financial Calculation Breakdown */}
              {(() => {
                const subtotalSum = Math.round(activeTableOrders.reduce((s, o) => s + Number(o.subtotal), 0));
                const taxSum = Math.round(activeTableOrders.reduce((s, o) => s + Number(o.tax), 0));
                const totalSum = Math.round(activeTableOrders.reduce((s, o) => s + Number(o.total), 0));
                const netAmountDue = Math.max(0, totalSum - Math.round(currentAdvancePayment));

                return (
                  <div className="space-y-1.5 pt-2 text-xs border-t border-border/50">
                    <div className="flex justify-between text-muted-foreground text-[11px]">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{currency} {subtotalSum.toLocaleString()}</span>
                    </div>
                    {activeTableDiscount > 0 && (
                      <div className="flex justify-between text-success text-[11px]">
                        <span>{activeTableDealName ?? "Discount"}</span>
                        <span className="font-mono tabular-nums">-{currency} {Math.round(activeTableDiscount).toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-muted-foreground text-[11px]">
                      <span>GST Tax ({taxRate}%)</span>
                      <span className="font-mono tabular-nums">{currency} {taxSum.toLocaleString()}</span>
                    </div>
                    {currentAdvancePayment > 0 && (
                      <div className="flex justify-between text-success font-semibold text-[11px]">
                        <span>Advance Paid Credit</span>
                        <span className="font-mono tabular-nums">-{currency} {Math.round(currentAdvancePayment).toLocaleString()}</span>
                      </div>
                    )}

                    <div className="flex justify-between items-center pt-2 border-t border-border/60 font-bold">
                      <span className="uppercase tracking-wider text-[11px] text-muted-foreground">Order Total</span>
                      <span className="text-2xl lg:text-3xl font-bold text-primary font-mono tracking-tight tabular-nums">
                        {currency} {netAmountDue.toLocaleString()}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* RIGHT COLUMN: Payment Methods & Settlement Flow */}
            <div className="space-y-3.5">
              {(() => {
                const totalSum = Math.round(activeTableOrders.reduce((s, o) => s + Number(o.total), 0));
                const netAmountDue = Math.max(0, totalSum - Math.round(currentAdvancePayment));
                const waiterEntriesTotal = Math.round(waiterPaymentEntries.reduce((s, e) => s + e.amount, 0));
                const waiterTotalPaid = waiterEntriesTotal;
                const waiterTotalDue = Math.max(0, netAmountDue - waiterEntriesTotal);

                return (
                  <div className="bg-muted/30 p-3.5 sm:p-4 rounded-2xl border border-border/60 space-y-3">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-foreground text-xs uppercase tracking-wider">Select Payment Method</span>
                      <span className="font-mono text-muted-foreground text-[11px]">
                        {waiterPaymentEntries.length > 0 ? (
                          waiterTotalPaid > netAmountDue ? (
                            <span className="text-success font-bold">Change: {currency} {(waiterTotalPaid - netAmountDue).toLocaleString()}</span>
                          ) : (
                            <>Remaining: <strong className={cn(waiterTotalDue > 0 ? "text-warning font-bold" : "text-success font-bold")}>{currency} {waiterTotalDue.toLocaleString()}</strong></>
                          )
                        ) : (
                          <>Due: <strong className="text-foreground font-bold">{currency} {netAmountDue.toLocaleString()}</strong></>
                        )}
                      </span>
                    </div>

                    {/* Method Chips */}
                    <div className="grid grid-cols-2 gap-2">
                      {(settings.paymentMethods ?? ["Cash", "JazzCash", "EasyPaisa", "Credit Card"]).map(pm => {
                        const IconComponent = getPaymentIcon(pm);
                        const isSelected = settlePaymentMethod === pm;
                        return (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => setSettlePaymentMethod(pm)}
                            className={cn(
                              "flex items-center justify-center gap-2 h-10 rounded-xl border text-xs font-semibold transition-all cursor-pointer",
                              isSelected
                                ? "border-2 border-primary bg-primary/10 text-primary font-bold shadow-xs"
                                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50"
                            )}
                          >
                            <IconComponent className="h-4 w-4 shrink-0" />
                            <span>{pm}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Amount Input with Add Button */}
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground">Rs.</span>
                        <Input
                          type="number"
                          step="1"
                          placeholder={`Amount (Due: ${waiterPaymentEntries.length > 0 ? waiterTotalDue : netAmountDue})`}
                          value={waiterGivenAmount === 0 ? "" : Math.round(waiterGivenAmount)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setWaiterGivenAmount(val === "" ? 0 : Math.round(Number(val)) || 0);
                          }}
                          className="h-10 pl-9 text-sm font-mono font-bold rounded-xl border-border/70 focus:border-primary focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-10 px-4 shrink-0 gap-1.5 gradient-primary text-primary-foreground font-bold rounded-xl shadow-xs"
                        onClick={() => {
                          const amt = Math.round(waiterGivenAmount > 0 ? waiterGivenAmount : waiterTotalDue);
                          if (amt <= 0) { toast.error("Enter a valid payment amount"); return; }
                          const nextTotal = waiterEntriesTotal + amt;
                          setWaiterPaymentEntries(prev => [...prev, { id: `pay-${Date.now()}`, method: settlePaymentMethod, amount: amt }]);
                          setWaiterGivenAmount(Math.max(0, Math.round(netAmountDue - nextTotal)));
                        }}
                      >
                        <Plus className="h-4 w-4" />Add
                      </Button>
                    </div>

                    {/* Added Payment Entries List */}
                    {waiterPaymentEntries.length > 0 && (
                      <div className="space-y-1.5 pt-0.5">
                        {waiterPaymentEntries.map(e => (
                          <div key={e.id} className="flex items-center justify-between text-xs bg-muted/40 border border-border/40 rounded-xl px-3 py-2">
                            <span className="font-semibold text-foreground">{e.method}</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-success tabular-nums">{currency} {e.amount.toLocaleString()}</span>
                              <button
                                onClick={() => {
                                  setWaiterPaymentEntries(prev => {
                                    const updated = prev.filter(x => x.id !== e.id);
                                    const newTotal = updated.reduce((s, x) => s + x.amount, 0);
                                    setWaiterGivenAmount(Math.max(0, Math.round(netAmountDue - newTotal)));
                                    return updated;
                                  });
                                }}
                                className="h-9 w-9 flex items-center justify-center text-destructive/70 hover:text-destructive transition-colors cursor-pointer"
                                aria-label="Remove payment entry"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}

                        <div className="flex justify-between items-center pt-2 border-t border-border/40 text-xs">
                          <span className="text-muted-foreground font-medium">Total Settled:</span>
                          <span className={cn("font-mono font-bold tabular-nums", waiterTotalPaid >= netAmountDue ? "text-success" : "text-warning")}>
                            {currency} {waiterTotalPaid.toLocaleString()} / {currency} {netAmountDue.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Change Return Banner when customer overpays */}
                    {waiterTotalPaid > netAmountDue && (
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-success/10 border border-success/30 text-success text-xs font-bold transition-all animate-in fade-in">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-success" />
                          <span>Change Return:</span>
                        </span>
                        <span className="font-mono text-sm tabular-nums">{currency} {(waiterTotalPaid - netAmountDue).toLocaleString()}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Primary Action Button */}
              {(() => {
                const totalSum = Math.round(activeTableOrders.reduce((s, o) => s + Number(o.total), 0));
                const netAmountDue = Math.max(0, totalSum - Math.round(currentAdvancePayment));
                const waiterEntriesTotal = Math.round(waiterPaymentEntries.reduce((s, e) => s + e.amount, 0));
                const isReady = !settlingBillingState && waiterPaymentEntries.length > 0 && waiterEntriesTotal >= netAmountDue;

                return (
                  <div className="pt-1">
                    <Button
                      className={cn(
                        "w-full h-11 text-xs font-bold rounded-xl gap-2 transition-all active:scale-[0.99] shadow-md",
                        isReady && !settlingBillingState
                          ? "gradient-primary text-primary-foreground font-bold shadow-primary/20"
                          : "bg-muted text-muted-foreground opacity-50 cursor-not-allowed"
                      )}
                      onClick={() => settleBilling(settlePaymentEntries(waiterPaymentEntries, netAmountDue))}
                      disabled={!isReady || settlingBillingState}
                    >
                      {settlingBillingState ? (
                        <><Loader2 className="h-4 w-4 animate-spin" />Processing Settlement...</>
                      ) : (
                        <><Check className="h-4 w-4" />Confirm Pay</>
                      )}
                    </Button>
                  </div>
                );
              })()}
            </div>

          </div>
        </DialogContent>
      </Dialog>

      {/* ── Guests Count Selection Dialog ── */}
      <Dialog open={showGuestsDialog} onOpenChange={setShowGuestsDialog}>
        <DialogContent className="w-[90vw] max-w-[380px] rounded-2xl bg-background border border-border text-foreground shadow-2xl">
          <DialogHeader className="pb-2 border-b border-border">
            <DialogTitle className="text-center text-lg font-bold flex items-center justify-center gap-2">
              <Users className="h-5 w-5 text-primary" /> Guests Count
            </DialogTitle>
            <DialogDescription className="sr-only">Select guest count and optionally link reservation</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 text-center">
            <p className="text-xs text-muted-foreground select-none">
              How many persons are seated at Table {selectedTable?.number}?
            </p>
            <div className="flex items-center justify-center gap-5 py-2">
              <Button aria-label="Remove one"
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-full border-border transition-all duration-200 hover:scale-105 active:scale-95"
                onClick={() => setGuestsCount(prev => Math.max(1, prev - 1))}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <div className="w-16 text-center">
                <span className="text-3xl font-semibold text-foreground tracking-tight select-none">
                  {guestsCount}
                </span>
                <span className="text-[10px] text-muted-foreground block font-semibold uppercase tracking-wider mt-0.5">Pax</span>
              </div>
              <Button aria-label="Add"
                variant="outline"
                size="icon"
                className="h-10 w-10 rounded-full border-border transition-all duration-200 hover:scale-105 active:scale-95"
                onClick={() => setGuestsCount(prev => Math.min(50, prev + 1))}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>

            {confirmedReservations.filter(r => r.status !== "completed" && r.status !== "cancelled" && r.status !== "seated").length > 0 && (
              <div className="text-left space-y-2 pt-3 border-t border-border/80">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-warning flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4" /> Link Today's Booking / Reservation
                  </Label>
                  {selectedReservationForSitting && (
                    <Badge variant="outline" className="text-[10px] bg-warning/10 text-warning border-warning/30 font-bold px-2 py-0.5 gap-1">
                      <Check className="h-3 w-3" /> Linked
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-tight">
                  Link a booking to auto-import customer, advance deposit, and pre-ordered food items directly into kitchen & billing.
                </p>
                <Select
                  value={selectedReservationForSitting || "none"}
                  onValueChange={(val) => {
                    if (val === "none") {
                      setSelectedReservationForSitting(null);
                    } else {
                      const resObj = confirmedReservations.find(r => r.id === val);
                      if (resObj) applyReservationToGuestsDialog(resObj);
                    }
                  }}
                >
                  <SelectTrigger className="h-11 text-xs rounded-xl border-warning/30 bg-warning/5 hover:bg-warning/10 text-foreground font-semibold transition-all shadow-2xs">
                    <SelectValue placeholder="Walk-in Customer (No reservation)">
                      {selectedReservationForSitting && selectedReservationForSitting !== "none" ? (() => {
                        const selRes = confirmedReservations.find(r => r.id === selectedReservationForSitting);
                        if (!selRes) return (
                          <span className="flex items-center gap-2 text-foreground font-medium">
                            <User className="h-4 w-4 text-muted-foreground shrink-0" />
                            Walk-in Customer (No reservation)
                          </span>
                        );
                        return (
                          <span className="flex items-center gap-2 font-bold text-foreground truncate">
                            <User className="h-4 w-4 text-warning shrink-0" />
                            <span>{selRes.customerName}</span>
                            <span className="text-warning font-mono">({selRes.time})</span>
                            {selRes.tableNumber && <span className="text-muted-foreground font-normal">• Table {selRes.tableNumber}</span>}
                          </span>
                        );
                      })() : (
                        <span className="flex items-center gap-2 text-foreground font-medium">
                          <User className="h-4 w-4 text-muted-foreground shrink-0" />
                          Walk-in Customer (No reservation)
                        </span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-w-[380px] p-1.5 rounded-2xl border-border bg-popover shadow-xl overflow-hidden">
                    <SelectItem value="none" className="font-semibold text-xs py-2.5 px-3 rounded-xl cursor-pointer flex items-center gap-2 mb-1">
                      <span className="flex items-center gap-2 text-foreground font-medium">
                        <User className="h-4 w-4 text-muted-foreground" />
                        Walk-in Customer (No reservation)
                      </span>
                    </SelectItem>
                    {confirmedReservations.filter(r => r.status !== "completed" && r.status !== "cancelled" && r.status !== "seated").map((r) => {
                      const preOrderCount = r.preOrderItems ? r.preOrderItems.length : 0;
                      return (
                        <SelectItem
                          key={r.id}
                          value={r.id}
                          textValue={`${r.customerName} (${r.time})`}
                          className="py-2.5 px-3 rounded-xl cursor-pointer my-1 border border-transparent hover:border-warning/30"
                        >
                          <div className="flex flex-col gap-1.5 w-full text-left">
                            <div className="font-bold text-xs flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground flex items-center gap-1.5">
                                <User className="h-3.5 w-3.5 text-primary" /> {r.customerName}
                              </span>
                              {r.customerPhone && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {r.customerPhone}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-semibold flex-wrap">
                              <span className="bg-warning/10 text-warning border border-warning/20 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                                <Clock className="h-3 w-3" /> {r.time}
                              </span>
                              {r.tableNumber && (
                                <span className="bg-muted text-muted-foreground border border-border/40 px-2 py-0.5 rounded-md font-medium">
                                  Table {r.tableNumber}
                                </span>
                              )}
                              {r.advancePaid ? (
                                <span className="bg-success/10 text-success border border-success/30 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                                  <Check className="h-3 w-3" /> Adv PKR {r.advancePaid}
                                </span>
                              ) : null}
                              {preOrderCount > 0 ? (
                                <span className="bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                                  <Utensils className="h-3 w-3" /> {preOrderCount} Pre-orders
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>

                {(() => {
                  const selRes = confirmedReservations.find(r => r.id === selectedReservationForSitting);
                  if (!selRes) return null;
                  const preOrderCount = selRes.preOrderItems ? selRes.preOrderItems.length : 0;
                  return (
                    <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs space-y-2 mt-2 shadow-2xs">
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span className="flex items-center gap-1.5">
                          <User className="h-4 w-4 text-warning" /> Linked: {selRes.customerName}
                        </span>
                        <span className="text-warning font-semibold flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" /> {selRes.time}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-medium flex-wrap">
                        {selRes.advancePaid ? (
                          <span className="text-success font-bold bg-success/10 px-2 py-0.5 rounded-md border border-success/20 flex items-center gap-1">
                            <Check className="h-3 w-3" /> Deposit Paid: PKR {selRes.advancePaid}
                          </span>
                        ) : null}
                        {preOrderCount > 0 ? (
                          <span className="text-primary font-bold bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20 flex items-center gap-1">
                            <Utensils className="h-3 w-3" /> {preOrderCount} Food items pre-ordered & ready to send to kitchen
                          </span>
                        ) : (
                          <span className="text-muted-foreground">No pre-ordered food items</span>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setShowGuestsDialog(false)}
              className="rounded-xl flex-1 border-border transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
            >
              Cancel
            </Button>
            <Button
              onClick={confirmGuestsCount}
              disabled={isSubmittingGuestsCount || startingSitting || placingOrder}
              className="gradient-primary text-primary-foreground font-bold rounded-xl flex-1 flex items-center justify-center gap-1.5 shadow-md transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {(isSubmittingGuestsCount || startingSitting || placingOrder) ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Starting...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> {guestsActionType === "start-sitting" ? "Start Sitting" : "Confirm Order"}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Customer History Dialog ── */}
      <Dialog open={showCustomerHistoryDialog} onOpenChange={setShowCustomerHistoryDialog}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              Customer History
            </DialogTitle>
          </DialogHeader>
          {customerHistory ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <User className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <p className="font-bold text-lg">{customerHistory.name}</p>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{customerHistory.phone || "No phone"}</span>
                    {customerHistory.customerType === "corporate" && <Badge className="text-[9px] bg-info/10 text-info">Corporate</Badge>}
                    {customerHistory.customerType === "vip" && <Badge className="text-[9px] bg-warning/10 text-warning">VIP</Badge>}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Card className="p-2.5 text-center rounded-xl">
                  <p className="text-lg font-bold text-primary">{customerHistory.orderCount}</p>
                  <p className="text-[10px] text-muted-foreground font-medium">Total Visits</p>
                </Card>
                <Card className="p-2.5 text-center rounded-xl">
                  <p className="text-lg font-bold">{currency} {customerHistory.totalSpent.toLocaleString()}</p>
                  <p className="text-[10px] text-muted-foreground font-medium">Total Spent</p>
                </Card>
                <Card className="p-2.5 text-center rounded-xl">
                  <p className="text-lg font-bold">{currency} {customerHistory.avgBill.toLocaleString()}</p>
                  <p className="text-[10px] text-muted-foreground font-medium">Avg Bill</p>
                </Card>
              </div>
              {customerHistory.topItems.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Favorite Items</p>
                  <div className="flex flex-wrap gap-1.5">
                    {customerHistory.topItems.map(([name, qty]) => (
                      <Badge key={name} variant="secondary" className="text-[10px] font-bold rounded-lg px-2 py-0.5">{name} ({qty}x)</Badge>
                    ))}
                  </div>
                </div>
              )}
              {customerHistory.recentOrders.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Recent Orders</p>
                  <div className="space-y-1.5">
                    {customerHistory.recentOrders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between text-xs bg-muted/50 rounded-xl px-3 py-2 border border-border/40">
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{o.orderNumber}</span>
                          <Badge variant="outline" className="text-[9px] font-bold">{o.type}</Badge>
                          <span className="text-muted-foreground text-[11px]">{new Date(o.createdAt).toLocaleDateString()}</span>
                        </div>
                        <span className="font-bold text-primary">{currency} {Number(o.total).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-8">No customer selected</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCustomerHistoryDialog(false)} className="rounded-xl">Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Today Reservations Details Dialog ── */}
      <Dialog open={showTodayReservationsDialog} onOpenChange={setShowTodayReservationsDialog}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl p-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-warning font-bold text-base">
              <BookOpen className="h-4.5 w-4.5" />
              Today's Reservations ({confirmedReservations.length})
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-1">
            {confirmedReservations.length > 0 ? (
              confirmedReservations.map((r) => {
                const effStatus = getEffectiveStatus(r);
                const preOrderCount = r.preOrderItems ? r.preOrderItems.length : 0;
                const foodSubtotal = r.subtotal || (r.preOrderItems ? r.preOrderItems.reduce((s: number, i: any) => s + Number(i.price) * Number(i.qty), 0) : 0);

                return (
                  <div
                    key={r.id}
                    className="p-3.5 border border-border/80 rounded-xl bg-card space-y-2.5 shadow-2xs transition-all duration-200 hover:shadow-xs"
                  >
                    {/* Header line: Customer Name & Phone, Status Badge */}
                    <div className="flex items-start justify-between gap-2 border-b border-border/40 pb-2">
                      <div>
                        <h3 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-primary" />
                          {r.customerName}
                        </h3>
                        {r.customerPhone && (
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5 font-medium">
                            <Phone className="h-3 w-3" /> {r.customerPhone}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {effStatus === "completed" && (
                          <Badge variant="outline" className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-muted text-muted-foreground flex items-center gap-1">
                            <Check className="h-3 w-3" /> Completed
                          </Badge>
                        )}
                        {effStatus === "seated" && (
                          <Badge variant="outline" className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-success/10 text-success border-success/30 flex items-center gap-1">
                            <Utensils className="h-3 w-3" /> Seated
                          </Badge>
                        )}
                        {effStatus === "not_arrived" && (
                          <Badge variant="outline" className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border bg-destructive/15 text-destructive border-destructive/30 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" /> Not Arrived
                          </Badge>
                        )}
                        {effStatus === "confirmed" && (
                          <Badge variant="outline" className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-info/10 text-info border-info/30 flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Confirmed
                          </Badge>
                        )}
                      </div>
                    </div>

                    {/* Info Pills Grid: Date, Time */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-muted/40 p-2 rounded-lg border border-border/30 flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 text-primary shrink-0" />
                        <div>
                          <span className="text-[9px] text-muted-foreground block font-semibold uppercase">Date</span>
                          <span className="font-bold text-foreground text-xs">{r.date}</span>
                        </div>
                      </div>
                      <div className="bg-muted/40 p-2 rounded-lg border border-border/30 flex items-center gap-2">
                        <Timer className="h-3.5 w-3.5 text-primary shrink-0" />
                        <div>
                          <span className="text-[9px] text-muted-foreground block font-semibold uppercase">Time</span>
                          <span className="font-bold text-foreground text-xs">{r.time}</span>
                        </div>
                      </div>
                    </div>

                    {/* Table & Pax Row */}
                    <div className="bg-muted/40 p-2 rounded-lg border border-border/30 flex items-center justify-between text-xs font-semibold">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Utensils className="h-3.5 w-3.5 text-warning" />
                        Table: <strong className="text-warning font-semibold">{r.tableNumber ? `Table ${r.tableNumber}` : "Unassigned"}</strong>
                      </span>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Users className="h-3 w-3" /> {r.guestCount} Pax
                      </span>
                    </div>

                    {/* Pre-Order Food Items Summary (if any) */}
                    {preOrderCount > 0 && (
                      <div className="bg-primary/5 border border-primary/20 rounded-xl p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between font-bold text-xs">
                          <span className="flex items-center gap-1 text-foreground">
                            <Utensils className="h-3.5 w-3.5 text-primary" /> Pre-Order Food ({preOrderCount} items)
                          </span>
                          <span className="text-primary font-bold">PKR {foodSubtotal.toLocaleString()}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground space-y-0.5 max-h-28 overflow-y-auto divide-y divide-border/20 pt-0.5">
                          {r.preOrderItems?.map((item: any, idx: number) => (
                            <div key={idx} className="flex justify-between pt-0.5 font-medium">
                              <span>{item.qty}x {item.name}</span>
                              <span className="font-mono font-semibold text-foreground">PKR {(item.price * item.qty).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Advance Deposit Badge */}
                    {r.advancePaid && Number(r.advancePaid) > 0 ? (
                      <div className="flex items-center justify-between bg-success/10 border border-success/30 text-success p-2 rounded-lg font-bold text-xs">
                        <span className="flex items-center gap-1">
                          <Check className="h-3.5 w-3.5 text-success" /> Advance Deposit Paid
                        </span>
                        <span className="font-semibold">PKR {Number(r.advancePaid).toLocaleString()}</span>
                      </div>
                    ) : null}

                    {r.specialRequests && (
                      <p className="text-[11px] italic text-muted-foreground bg-muted/40 p-2 rounded-lg border border-border/30">
                        "{r.specialRequests}"
                      </p>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="text-center py-12 text-muted-foreground">
                <BookOpen className="h-10 w-10 mx-auto opacity-30 mb-2 text-primary" />
                <p className="text-base font-bold text-foreground">No reservations scheduled for today</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowTodayReservationsDialog(false)} className="rounded-xl">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* My Collection Dialog */}
      <Dialog open={showMyCollectionDialog} onOpenChange={setShowMyCollectionDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-success">
              <Wallet className="h-5 w-5" />
              My Collection & Active Balance
            </DialogTitle>
            <DialogDescription>
              Active table sales collected under your account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Total Card */}
            <div className="p-4 rounded-xl bg-success/10 border border-success/20 text-center">
              <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold block">Total Expected Collection</span>
              <span className="text-2xl font-bold text-success font-mono">
                {currency} {(myActiveCash?.totalExpected || 0).toLocaleString()}
              </span>
            </div>

            {/* Sales Breakdown */}
            <div className="flex flex-wrap gap-2 text-center text-xs justify-center">
              {(settings?.paymentMethods && settings.paymentMethods.length > 0 ? settings.paymentMethods : ['Cash', 'Credit Card', 'Account', 'JazzCash', 'EasyPaisa']).map((m) => {
                const val = myActiveCash?.byMethod?.[m] ?? (m.toLowerCase() === 'cash' ? (myActiveCash?.expectedCash || 0) : m.toLowerCase().includes('card') ? (myActiveCash?.expectedCard || 0) : 0);
                return (
                  <div key={m} className="p-2 rounded-lg bg-card border border-border flex-1 min-w-[75px]">
                    <span className="text-muted-foreground block text-[10px] uppercase truncate">{m}</span>
                    <span className="font-bold text-foreground font-mono">{currency} {val.toLocaleString()}</span>
                  </div>
                );
              })}
            </div>

            {/* Orders List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>Active Orders ({myActiveCash?.orderCount || 0})</span>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {myActiveCash?.orders && myActiveCash.orders.length > 0 ? (
                  myActiveCash.orders.map((ord: any) => (
                    <div key={ord.id} className="p-2 rounded-lg bg-card border border-border/60 flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold font-mono">#{ord.orderNo || ord.orderNumber || ord.id.slice(-6)}</span>
                          {ord.channel && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 font-semibold border-success/30 text-success">
                              {ord.channel}
                            </Badge>
                          )}
                        </div>
                        <span className="text-muted-foreground">({ord.paymentMethod || 'Cash'})</span>
                      </div>
                      <span className="font-bold font-mono text-success shrink-0">
                        {currency} {(Number(ord.staffAmount ?? ord.total ?? 0)).toLocaleString()}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-4 text-xs text-muted-foreground">
                    No active uncleared orders found.
                  </div>
                )}
              </div>
            </div>

            {/* Manager Notice */}
            <div className="p-3 rounded-lg bg-warning/10 border border-warning/20 text-xs text-warning flex items-start gap-2">
              <Info className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Hand this cash over to the Manager to clear your balance.</span>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowMyCollectionDialog(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Order Placed / Settled Print Options Modal (KOT, Bill, Dual) ── */}
      <OrderPlacedPrintModal
        open={showOrderPlacedModal}
        onOpenChange={setShowOrderPlacedModal}
        slipData={placedOrderSlip}
      />
    </div>
  );
};

export default WaiterPanel;
