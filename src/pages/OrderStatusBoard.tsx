import { formatMinutes } from "@/lib/formatMinutes";
import { useState, useEffect, useCallback, useMemo, Fragment } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, RefreshCw, Bell, Clock, BarChart3, TrendingUp, ShoppingBag,
  AlertCircle, ChefHat, CheckCircle2, Timer, UtensilsCrossed,
  ShoppingCart, Truck, CreditCard, Banknote, Receipt, Check, Loader2,
  Columns, LayoutGrid, Sparkles, User, Flame, Printer, Gift, Navigation, ArrowUpRight, LocateFixed, Globe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { isAwaitingAcceptance } from "@/lib/orderAcceptance";
import { isUnpaidWebsitePickup } from "@/lib/websitePickup";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { statusTone } from "@/lib/statusTone";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { AlertsBell } from "@/components/alerts/AlertsBell";
import { orderService, KitchenRecord } from "@/services/order.service";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { useOrderEvents } from "@/hooks/use-order-events";
import { OrderPlacedPrintModal, type PlacedOrderSlipData } from "@/components/pos/OrderPlacedPrintModal";
import { orderMapsUrl, hasLivePoint } from "@/lib/maps";
import { useWebsiteOrders } from "@/hooks/useWebsiteOrders";
import { WebsiteOrdersInbox } from "@/components/website/WebsiteOrdersInbox";
import { GiftNote } from "@/components/website/GiftNote";

// ─── Status Definitions & Professional Theme Config ───────────────────────

type FilterStatus = "active" | "pending" | "preparing" | "ready" | "completed";

interface StatusConfigItem {
  label: string;
  bgActive: string;
  text: string;
  iconBg: string;
  icon: typeof Clock;
  pill: string;
}

// Colors for the four real statuses come from the shared statusTone module so this board
// agrees with KitchenPanel. "active" is an aggregate filter, not a real status, so it uses
// neutral primary-family tokens.
const buildStatusConfig = (
  status: "pending" | "preparing" | "ready" | "completed",
  icon: typeof Clock,
): StatusConfigItem => {
  const tone = statusTone(status);
  return {
    label: tone.label,
    bgActive: `${tone.tile} shadow-sm`,
    text: tone.text,
    iconBg: tone.tile,
    icon,
    pill: tone.badge,
  };
};

const statusConfig: Record<FilterStatus, StatusConfigItem> = {
  active: {
    label: "All Active",
    bgActive: "bg-primary/15 text-primary border-primary/40 shadow-sm",
    text: "text-primary",
    iconBg: "bg-primary/15 text-primary",
    icon: Flame,
    pill: "bg-primary text-primary-foreground",
  },
  pending: buildStatusConfig("pending", AlertCircle),
  preparing: buildStatusConfig("preparing", ChefHat),
  ready: buildStatusConfig("ready", CheckCircle2),
  completed: buildStatusConfig("completed", Check),
};

type ItemKitchenStatus = "pending" | "preparing" | "ready";

const ITEM_STATUS_ICON: Record<ItemKitchenStatus, typeof Clock> = {
  pending: AlertCircle,
  preparing: ChefHat,
  ready: CheckCircle2,
};

const ITEM_STATUS_SHORT: Record<ItemKitchenStatus, string> = {
  pending: "Pend",
  preparing: "Prep",
  ready: "Ready",
};

interface ItemCookInfo {
  cookTime: number;
  elapsedMin: number;
  remainingMin: number;
  isOverdue: boolean;
  overdueMin: number;
}

// Compact per-dish status pill (Pend / Prep / Ready) — one shared implementation instead of
// a hand-copied 3-branch ternary per call site.
const ItemStatusPill = ({ status }: { status: ItemKitchenStatus }) => {
  const Icon = ITEM_STATUS_ICON[status];
  return (
    <span
      className={cn(
        "px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 flex items-center gap-1",
        statusTone(status).badge,
      )}
    >
      <Icon className={cn("h-3 w-3", status === "preparing" && "animate-pulse")} /> {ITEM_STATUS_SHORT[status]}
    </span>
  );
};

// Per-dish countdown / state pill shown on the right of each item row.
// `compact` = the smaller variant used for deal sub-items.
const ItemTimerPill = ({ status, cook, compact = false }: { status: ItemKitchenStatus; cook: ItemCookInfo; compact?: boolean }) => {
  const iconCls = compact ? "h-3 w-3" : "h-3.5 w-3.5";
  const base = cn(
    "font-mono font-bold rounded-md border flex items-center gap-1 shadow-xs",
    compact ? "text-[11px] px-1.5 py-0.5" : "text-xs px-2 py-0.5",
  );

  if (status === "ready") {
    return (
      <span className={cn(base, statusTone("ready").badge)}>
        <Check className={cn(iconCls, "stroke-[3]")} /> Done
      </span>
    );
  }

  if (status === "preparing") {
    if (cook.isOverdue) {
      return (
        <span className={cn(base, "bg-destructive text-destructive-foreground border-destructive shadow-md animate-pulse")}>
          <AlertCircle className={iconCls} />
          {compact ? `+${formatMinutes(cook.overdueMin)}` : `+${formatMinutes(cook.overdueMin)} overdue`}
        </span>
      );
    }
    return (
      <span className={cn(base, statusTone("preparing").badge)}>
        {cook.cookTime > 0 ? (
          <>
            <Clock className={cn(iconCls, "animate-pulse")} />
            {compact ? `${cook.remainingMin}m` : `${cook.remainingMin}m left`}
          </>
        ) : (
          <>
            <Clock className={iconCls} />
            {cook.elapsedMin}m
          </>
        )}
      </span>
    );
  }

  return (
    <span className={cn(base, statusTone("pending").badge)}>
      <Timer className={iconCls} />
      {cook.cookTime > 0 ? `${cook.cookTime}m est` : "In Queue"}
    </span>
  );
};

// Placeholder shaped like an order card (header strip, customer row, two item rows, footer).
const OrderCardSkeleton = () => (
  <Card className="border border-border/70 bg-card rounded-xl overflow-hidden">
    <CardContent className="p-0">
      <div className="px-3.5 py-2.5 flex items-center justify-between border-b border-border/50 bg-muted/20">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-5 w-12 rounded-full" />
      </div>
      <div className="p-3.5 space-y-2.5">
        <Skeleton className="h-3.5 w-40" />
        <div className="space-y-2">
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        <Skeleton className="h-9 w-full rounded-lg" />
      </div>
    </CardContent>
  </Card>
);

// Status badge for the order-detail table (Ready / Preparing / Pending).
const ItemStatusBadge = ({ status }: { status: ItemKitchenStatus }) => {
  const tone = statusTone(status);
  return (
    <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0 font-bold", tone.badge)}>
      {tone.label}
    </Badge>
  );
};

// 3 Main Order Type Columns
type OrderColumnKey = "dine-in" | "takeaway" | "delivery";

interface OrderColumnConfig {
  key: OrderColumnKey;
  title: string;
  subtitle: string;
  icon: typeof UtensilsCrossed;
  types: string[];
  iconBg: string;
  badgeBg: string;
}

// Channels (Dine In / Take Away / Delivery) are NOT statuses, so they must not borrow the
// warning/info/success/destructive status hues that sit on the same cards. Neutral chips;
// each channel is told apart by its own icon + label text.
const CHANNEL_ICON_BG = "bg-primary/10 text-primary border border-primary/20";
const CHANNEL_BADGE_BG = "bg-muted text-foreground border border-border";

const orderColumns: OrderColumnConfig[] = [
  {
    key: "dine-in",
    title: "Dine In & Tables",
    subtitle: "Dine In & Self Order",
    icon: UtensilsCrossed,
    types: ["Dine In", "Self Order"],
    iconBg: CHANNEL_ICON_BG,
    badgeBg: CHANNEL_BADGE_BG,
  },
  {
    key: "takeaway",
    title: "Take Away & Pickup",
    subtitle: "Take Away & Walk-in",
    icon: ShoppingCart,
    types: ["Take Away", "Walk-in"],
    iconBg: CHANNEL_ICON_BG,
    badgeBg: CHANNEL_BADGE_BG,
  },
  {
    key: "delivery",
    title: "Delivery & Online",
    subtitle: "Delivery, Foodpanda & Online",
    icon: Truck,
    types: ["Delivery", "Foodpanda", "Online"],
    iconBg: CHANNEL_ICON_BG,
    badgeBg: CHANNEL_BADGE_BG,
  },
];

const normalize = (o: any) => ({
  ...o,
  customer: o.customerName || o.customer || "Walk-in",
  staff: o.acceptedByName || o.staffName || o.staff || "",
  phone: o.phone || "",
  total: Number(o.total),
  advancePayment: Number(o.advancePayment ?? 0),
  date: o.date ? new Date(o.date).toISOString().split("T")[0] : "",
  items: (o.items || []).map((i: any) => ({ ...i, price: Number(i.price) })),
});

// PKT-aware date string — Pakistan is UTC+5 and the browser/server clock may be on a
// different timezone, so any "is this the same calendar day" comparison must shift by
// +5h before taking the ISO date (root CLAUDE.md's "PKT Timezone Pattern"), not rely on
// raw local/UTC Date methods.
const pktDateStr = (input?: string | number | Date): string => {
  if (!input) return "";
  const d = new Date(input);
  if (isNaN(d.getTime())) return "";
  return new Date(d.getTime() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
};

// ─── Main Component ─────────────────────────────────────────────────────────

const OrderStatusBoard = () => {
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  // Website orders are approved here and nowhere else: a sixth tile opens their inbox in place of the board.
  const canWebsite = hasPermission("website-orders");
  const { pendingCount: websitePending, refundsDue: websiteRefundsDue } = useWebsiteOrders();
  const [searchParams] = useSearchParams();
  const [showWebsite, setShowWebsite] = useState(false);
  // Keyed on searchParams: the new-order toast links to ?tab=website while this page may already be open.
  useEffect(() => {
    if (canWebsite && searchParams.get("tab") === "website") setShowWebsite(true);
  }, [searchParams, canWebsite]);
  const { foodMenuItems, settings, currency } = useData();
  // name → menu item, built once per menu change. The board's per-item status
  // and cook-time helpers run for every item of every card on the 1-second
  // clock tick; a linear `foodMenuItems.find` there was O(items × menu).
  const menuItemByName = useMemo(() => {
    const m = new Map<string, any>();
    for (const fi of foodMenuItems as any[]) if (!m.has(fi.name)) m.set(fi.name, fi);
    return m;
  }, [foodMenuItems]);
  const [allOrders, setAllOrders] = useState<any[]>([]);
  // False until the first fetch attempt has settled (success or failure) — keeps the
  // board from flashing the empty "No Orders Found" state before any data has arrived.
  const [hasLoaded, setHasLoaded] = useState(false);
  const [activeStatus, setActiveStatus] = useState<FilterStatus>("active");
  const [viewMode, setViewMode] = useState<"columns" | "grid">("columns");
  const [time, setTime] = useState(new Date());
  const [autoRefresh] = useState(true);
  const [soundAlert, setSoundAlert] = useState(false);
  const [kitchens, setKitchens] = useState<KitchenRecord[]>([]);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [showOrderPlacedModal, setShowOrderPlacedModal] = useState(false);
  const [placedOrderSlip, setPlacedOrderSlip] = useState<PlacedOrderSlipData | null>(null);

  const handleOpenPrintModal = (order: any) => {
    const slipItems = (order.items || []).map((i: any) => ({
      id: i.id,
      name: i.name,
      qty: Number(i.qty) || 1,
      price: Number(i.price) || 0,
      discount: Number(i.discount) || 0,
      modifiers: i.modifiers || [],
      notes: i.notes || null,
      dealName: i.dealName || null,
    }));

    setPlacedOrderSlip({
      orderNumber: order.orderNumber,
      orderType: order.type,
      tableNumber: order.tableNumber || null,
      customerName: order.customer || "Walk-in",
      customerPhone: order.phone,
      customerAddress: order.deliveryAddress,
      staffName: order.staff || user?.name || "Cashier",
      items: slipItems,
      subtotal: Number(order.subtotal ?? order.total ?? 0),
      discount: Number(order.discount) || 0,
      tax: Number(order.tax) || 0,
      deliveryFee: Number(order.deliveryFee) || 0,
      total: Number(order.total) || 0,
      advancePayment: order.advancePayment ? Number(order.advancePayment) : undefined,
      netPayable: Number(order.total) - Number(order.advancePayment || 0),
      paymentMethod: order.paymentMethod || "Cash",
      dateStr: order.date || new Date().toLocaleDateString(),
      timeStr: order.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      restaurantName: settings?.restaurantName || "OVENISTO",
      restaurantAddress: settings?.address,
      restaurantPhone: settings?.phone,
      currency: currency || "Rs.",
    });
    setShowOrderPlacedModal(true);
  };

  useEffect(() => {
    orderService.getKitchens().then(setKitchens).catch(() => { });
  }, []);

  const loadOrders = useCallback(async () => {
    try {
      const res = await orderService.getOrders({ limit: 200 });
      // Same gate as KitchenPanel: hide self/website orders until staff accepts them.
      setAllOrders((res.data || [])
        .filter((o) => !isAwaitingAcceptance(o))
        .map(normalize));
    } catch {
      // Silent: the 60s poll / socket events retry. hasLoaded still flips below so the
      // board leaves its skeleton state instead of spinning forever.
    } finally {
      setHasLoaded(true);
    }
  }, []);

  const handleOrderEvent = useCallback((payload?: any) => {
    if (payload && typeof payload === "object" && payload.id) {
      const norm = normalize(payload);
      const awaitingAcceptance = isAwaitingAcceptance(norm);

      setAllOrders((prev) => {
        if (awaitingAcceptance || norm.status === "cancelled") {
          return prev.filter((o) => o.id !== norm.id);
        }
        const exists = prev.some((o) => o.id === norm.id);
        if (exists) {
          return prev.map((o) => (o.id === norm.id ? norm : o));
        }
        return [norm, ...prev];
      });
    } else {
      loadOrders();
    }
  }, [loadOrders]);

  useEffect(() => { const t = setInterval(() => setTime(new Date()), 1000); return () => clearInterval(t); }, []);
  useOrderEvents(handleOrderEvent);
  useVisiblePolling(loadOrders, 60000, autoRefresh);

  // "Is this order from today" — the single source of truth for "today" on this page,
  // used for both the Completed status count/filter AND the footer's Today's
  // Orders/Revenue KPIs (previously two independent, disagreeing checks; see pktDateStr
  // above for why the comparison must be PKT-aware).
  const isTodayOrder = useCallback((o: any) => {
    const todayStr = pktDateStr(Date.now());
    const dStr = pktDateStr(o.createdAt) || pktDateStr(o.date);
    return dStr === todayStr;
  }, []);

  // ── Status Filter Counts ──
  const statusCounts: Record<FilterStatus, number> = useMemo(() => ({
    active: allOrders.filter((o) => o.status === "pending" || o.status === "preparing" || o.status === "ready").length,
    pending: allOrders.filter((o) => o.status === "pending").length,
    preparing: allOrders.filter((o) => o.status === "preparing").length,
    ready: allOrders.filter((o) => o.status === "ready").length,
    completed: allOrders.filter((o) => o.status === "completed" && isTodayOrder(o)).length,
  }), [allOrders, isTodayOrder]);

  // Active status orders list
  const activeStatusOrders = useMemo(() => {
    if (activeStatus === "active") {
      return allOrders.filter((o) => o.status === "pending" || o.status === "preparing" || o.status === "ready");
    }
    if (activeStatus === "completed") {
      return allOrders.filter((o) => o.status === "completed" && isTodayOrder(o));
    }
    return allOrders.filter((o) => o.status === activeStatus);
  }, [allOrders, activeStatus, isTodayOrder]);

  // Group active orders by column (Dine In, Takeaway, Delivery)
  const ordersByColumn = useMemo(() => {
    const map: Record<OrderColumnKey, any[]> = {
      "dine-in": [],
      takeaway: [],
      delivery: [],
    };
    activeStatusOrders.forEach((o) => {
      if (orderColumns[0].types.includes(o.type)) {
        map["dine-in"].push(o);
      } else if (orderColumns[1].types.includes(o.type)) {
        map["takeaway"].push(o);
      } else {
        map["delivery"].push(o);
      }
    });
    return map;
  }, [activeStatusOrders]);

  const todayOrders = useMemo(() => allOrders.filter(isTodayOrder), [allOrders, isTodayOrder]);
  // Cancelled orders never count toward revenue (matches Shifts.tsx / POS.tsx shiftSales).
  const todayRevenue = useMemo(
    () => todayOrders
      .filter((o: any) => (o.status || "").toLowerCase() !== "cancelled")
      .reduce((s: number, o: any) => s + o.total, 0),
    [todayOrders]
  );

  // ── Helpers ──
  // A bare "Cash on Delivery" order only counts as paid once an advance was actually
  // collected at the counter (Number(advancePayment) > 0) — otherwise no money has
  // changed hands yet. Mirrors the COD rule inside POS.tsx / Shifts.tsx's isSettledOrder.
  const isPaid = (o: any) => {
    if (!o.paymentMethod) return false;
    const method = String(o.paymentMethod).toLowerCase().trim();
    if (method === "pending" || method === "unpaid") return false;
    if (method === "cash on delivery" || method === "cod" || method === "cash-on-delivery") {
      return Number(o.advancePayment || 0) > 0;
    }
    return true;
  };

  const getItemKitchenStatus = useCallback((item: any, order: any): "pending" | "preparing" | "ready" => {
    if (order.status === "ready" || order.status === "completed") return "ready";

    const categoryName = item.categoryName || menuItemByName.get(item.name)?.category?.name || (item.category as any)?.name;

    // No category, or no active kitchen owns it → this dish isn't kitchen-routed,
    // so it just tracks the order's own state.
    if (!categoryName) {
      return order.status === "preparing" ? "preparing" : "pending";
    }
    const assignedKitchen = kitchens.find(k => (k.status === "active" || !k.status) && k.assignedCategories?.includes(categoryName));
    if (!assignedKitchen) return order.status === "preparing" ? "preparing" : "pending";

    // This dish IS kitchen-routed: its status is its OWN per-item ticket's
    // status, by its per-line key (deal or plain); a legacy line with no key
    // uses the shared per-kitchen ticket. No ticket yet → pending. It does NOT
    // inherit "preparing" from a sibling dish that was started.
    const itemKey = item.dealItemKey || null;
    const prog = itemKey
      ? (Array.isArray(order.kitchenDealProgress) ? order.kitchenDealProgress : []).find(
          (p: any) => p.kitchenId === assignedKitchen.id && p.dealItemKey === itemKey,
        )
      : (Array.isArray(order.kitchenProgress) ? order.kitchenProgress : []).find(
          (p: any) => p.kitchenId === assignedKitchen.id,
        );
    if (prog) return prog.status as "pending" | "preparing" | "ready";
    return "pending";
  }, [kitchens, menuItemByName]);

  const getElapsed = (order: any) => {
    try {
      const created = new Date(order.createdAt || order.date);
      const diff = Math.max(0, Math.floor((time.getTime() - created.getTime()) / 60000));
      if (diff < 60) return `${diff}m`;
      return `${Math.floor(diff / 60)}h ${diff % 60}m`;
    } catch { return "—"; }
  };

  const getCookingInfo = (order: any) => {
    const maxCookTime = Math.max(...order.items.map((i: any) => {
      if (i.cookingTime) return i.cookingTime;
      return menuItemByName.get(i.name)?.cookingTime || 0;
    }), 0);
    if (maxCookTime <= 0) return null;
    try {
      const prepStart = order.status === "preparing" && order.updatedAt ? new Date(order.updatedAt) : new Date(order.createdAt || order.date);
      const elapsedMin = Math.max(0, Math.floor((time.getTime() - prepStart.getTime()) / 60000));
      const remainingMin = Math.max(0, maxCookTime - elapsedMin);
      const progress = Math.min(100, (elapsedMin / maxCookTime) * 100);
      return { maxCookTime, elapsedMin, remainingMin, progress, isOverdue: elapsedMin > maxCookTime };
    } catch { return null; }
  };

  const getItemCookingInfo = useCallback((item: any, order: any) => {
    const mi = menuItemByName.get(item.name);
    const cookTime = item.cookingTime || (mi as any)?.cookingTime || 0;
    try {
      const categoryName = item.categoryName || mi?.category?.name || (item.category as any)?.name;
      const assignedKitchen = categoryName ? kitchens.find(k => (k.status === "active" || !k.status) && k.assignedCategories?.includes(categoryName)) : null;
      // This dish's own per-item ticket (deal or plain key); legacy null-key
      // lines fall back to the shared per-kitchen ticket.
      const itemKey = item.dealItemKey || null;
      const prog = !assignedKitchen
        ? null
        : itemKey && Array.isArray(order.kitchenDealProgress)
          ? order.kitchenDealProgress.find((p: any) => p.kitchenId === assignedKitchen.id && p.dealItemKey === itemKey)
          : Array.isArray(order.kitchenProgress)
            ? order.kitchenProgress.find((p: any) => p.kitchenId === assignedKitchen.id)
            : null;

      // Start elapsed calculation ONLY from when THIS kitchen accepted the order (prog.updatedAt).
      // Fallback to order.updatedAt (if order is preparing) or current time (so 0m elapsed if no timestamp exists).
      // Crucially, NEVER fall back to order.createdAt / order.date when calculating item prep time,
      // so time spent waiting in Pending is never counted against the item's prep timer!
      const prepStart = (prog && prog.updatedAt && prog.status === "preparing")
        ? new Date(prog.updatedAt)
        : (order.status === "preparing" && order.updatedAt ? new Date(order.updatedAt) : new Date(time.getTime()));

      const elapsedMin = Math.max(0, Math.floor((time.getTime() - prepStart.getTime()) / 60000));
      const remainingMin = cookTime - elapsedMin;
      const isOverdue = cookTime > 0 && elapsedMin > cookTime;
      const overdueMin = isOverdue ? elapsedMin - cookTime : 0;
      return { cookTime, elapsedMin, remainingMin, isOverdue, overdueMin };
    } catch {
      return { cookTime: 0, elapsedMin: 0, remainingMin: 0, isOverdue: false, overdueMin: 0 };
    }
  }, [menuItemByName, kitchens, time]);

  const handleStatusUpdate = async (orderId: string, newStatus: string) => {
    const targetOrder = allOrders.find(o => o.id === orderId);
    if (targetOrder?.hasPendingCancellationRequest) {
      toast.error("Cannot update status while a cancellation request is pending approval.");
      return;
    }
    setUpdatingOrderId(orderId);
    try {
      await orderService.updateOrderStatus(orderId, newStatus);
      setAllOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: newStatus } : o));
      if (selectedOrder && selectedOrder.id === orderId) {
        setSelectedOrder(prev => prev ? { ...prev, status: newStatus } : null);
      }
      // Human order number (e.g. ORD-020); the raw DB id suffix is only a last-resort fallback.
      const orderLabel = targetOrder?.orderNumber || `#${orderId.slice(-4)}`;
      toast.success(`Order ${orderLabel} updated to ${newStatus}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update order status");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  type BoardDisplayRow =
    | {
        kind: "deal";
        dealKey: string;
        dealName: string;
        items: any[];
        gross: number;
        discount: number;
        netTotal: number;
        status: "pending" | "preparing" | "ready";
        cookInfo: {
          cookTime: number;
          elapsedMin: number;
          remainingMin: number;
          isOverdue: boolean;
          overdueMin: number;
        };
      }
    | {
        kind: "plain";
        item: any;
        status: "pending" | "preparing" | "ready";
        cookInfo: {
          cookTime: number;
          elapsedMin: number;
          remainingMin: number;
          isOverdue: boolean;
          overdueMin: number;
        };
      };

  const groupOrderItemsForStatusBoard = useCallback((order: any): BoardDisplayRow[] => {
    const rawItems = order.items || [];
    const rows: BoardDisplayRow[] = [];
    const dealGroups: Record<string, { dealName: string; items: any[] }> = {};

    for (const item of rawItems) {
      let dealKey: string | null = null;
      let dealName: string | null = null;

      if (item.dealLineId) {
        dealKey = item.dealLineId;
        dealName = item.dealName || "Deal";
      } else if (item.dealName) {
        dealKey = `deal-${item.dealName}`;
        dealName = item.dealName;
      } else if (
        item.name &&
        item.name.includes(":") &&
        (item.name.includes("(Free)") ||
          item.name.includes("(Discounted)") ||
          item.name.toLowerCase().includes("deal") ||
          item.name.toLowerCase().includes("offer") ||
          item.name.toLowerCase().includes("combo") ||
          item.name.toLowerCase().includes("feast"))
      ) {
        // A plain line-item discount does NOT make something a deal — only the
        // dealId/dealName fields or an explicit deal marker in the name do.
        const parts = item.name.split(":");
        dealName = parts[0].trim();
        dealKey = `deal-prefix-${dealName}`;
      }

      if (dealKey && dealName) {
        if (!dealGroups[dealKey]) {
          dealGroups[dealKey] = { dealName, items: [] };
        }
        const cleanName =
          item.name && item.name.startsWith(`${dealName}:`)
            ? item.name.replace(`${dealName}:`, "").trim()
            : item.name;
        dealGroups[dealKey].items.push({ ...item, name: cleanName });
      } else {
        const status = getItemKitchenStatus(item, order);
        const cookInfo = getItemCookingInfo(item, order);
        rows.push({ kind: "plain", item, status, cookInfo });
      }
    }

    const dealRows: BoardDisplayRow[] = Object.entries(dealGroups).map(([key, group]) => {
      const gross = group.items.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0);
      const discount = group.items.reduce((s, i) => s + Number(i.discount || 0), 0);
      const netTotal = Math.max(0, gross - discount);

      // Compute overall deal status
      const subStatuses = group.items.map((i) => getItemKitchenStatus(i, order));
      const status: "pending" | "preparing" | "ready" =
        subStatuses.every((s) => s === "ready")
          ? "ready"
          : subStatuses.some((s) => s === "preparing")
          ? "preparing"
          : "pending";

      // Compute maximum cooking time info for the deal
      const cookInfos = group.items.map((i) => getItemCookingInfo(i, order));
      const maxCookTime = Math.max(...cookInfos.map((c) => c.cookTime), 0);
      const maxElapsed = Math.max(...cookInfos.map((c) => c.elapsedMin), 0);
      const minRemaining = Math.max(0, maxCookTime - maxElapsed);
      const isOverdue = cookInfos.some((c) => c.isOverdue);
      const overdueMin = Math.max(...cookInfos.map((c) => c.overdueMin), 0);

      return {
        kind: "deal",
        dealKey: key,
        dealName: group.dealName,
        items: group.items,
        gross,
        discount,
        netTotal,
        status,
        cookInfo: {
          cookTime: maxCookTime,
          elapsedMin: maxElapsed,
          remainingMin: minRemaining,
          isOverdue,
          overdueMin,
        },
      };
    });

    return [...dealRows, ...rows];
  }, [getItemKitchenStatus, getItemCookingInfo]);

  // ── Render Individual Order Card ──
  const renderOrderCard = (order: any) => {
    const elapsed = getElapsed(order);
    const paid = isPaid(order);
    const cookInfo = getCookingInfo(order);
    const displayRows = groupOrderItemsForStatusBoard(order);

    return (
      <Card
        key={order.id}
        onClick={() => setSelectedOrder(order)}
        className="cursor-pointer hover:border-primary/50 hover:shadow-md transition-all duration-150 border border-border/70 bg-card rounded-xl overflow-hidden group"
      >
        <CardContent className="p-0">
          {/* Card Top Banner with Order Number, Type, Table, Elapsed Time & Print Button */}
          <div className="px-3.5 py-2.5 flex items-center justify-between border-b border-border/50 bg-muted/20">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm tracking-tight text-foreground">{order.orderNumber}</span>
              <Badge variant="outline" className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-background/80 border-border/60">
                {order.type}
              </Badge>
              {order.tableNumber && (() => {
                const sameTableOrders = allOrders.filter(o => o.tableNumber === order.tableNumber && o.status !== "cancelled");
                const orderIdx = sameTableOrders.findIndex(o => o.id === order.id);
                return (
                  <Badge className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground">
                    T-{order.tableNumber}{sameTableOrders.length > 1 ? ` (${orderIdx + 1}/${sameTableOrders.length})` : ""}
                  </Badge>
                );
              })()}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors p-0 cursor-pointer border border-border/40 bg-background/80"
                title="Print Slip (KOT / Bill)"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenPrintModal(order);
                }}
              >
                <Printer className="h-3.5 w-3.5" />
              </Button>
              <span className="text-[10px] font-mono font-bold text-muted-foreground bg-background/80 px-2 py-0.5 rounded-full flex items-center gap-1 border border-border/50">
                <Timer className="h-3 w-3 text-primary" />
                {elapsed}
              </span>
            </div>
          </div>

          {/* Card Main Info */}
          <div className="p-3.5 space-y-2.5">
            {/* Customer & Staff */}
            <div className="flex flex-wrap items-center justify-between text-xs gap-x-2 gap-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <User className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="font-bold text-foreground break-words leading-tight min-w-0">{order.customer}</span>
              </div>
              {order.staff && (
                <span className="text-[10px] text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-full shrink-0 border border-border/30">
                  {order.staff}
                </span>
              )}
            </div>

            {/* Items List — High Contrast, Ultra-Readable with Full Item Breakdown & Deal Grouping */}
            <div className="bg-background/80 dark:bg-muted/20 rounded-xl p-2 space-y-2 border border-border/60 shadow-xs max-h-72 overflow-y-auto scrollbar-thin">
              {displayRows.map((row, i) => {
                if (row.kind === "deal") {
                  return (
                    <div
                      key={row.dealKey || i}
                      className="rounded-xl bg-card border border-primary/30 p-2.5 space-y-2 shadow-2xs hover:border-primary/50 transition-all"
                    >
                      {/* Deal Header: Deal Tag + Deal Name */}
                      <div className="flex items-start justify-between text-xs gap-2 pb-1 border-b border-primary/20">
                        <div className="flex items-start gap-1.5 min-w-0">
                          <Badge
                            variant="outline"
                            className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider shrink-0 gap-0.5"
                          >
                            <Gift className="h-2.5 w-2.5" /> Deal
                          </Badge>
                          <span className="font-semibold text-xs text-foreground break-words leading-tight min-w-0">{row.dealName}</span>
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          {row.items.length} items
                        </span>
                      </div>

                      {/* Deal Sub-Items List — Individual Kitchen Status & Timer for each item! */}
                      <div className="space-y-1.5">
                        {row.items.map((subItem: any, subIdx: number) => {
                          const subStatus = getItemKitchenStatus(subItem, order);
                          const subCook = getItemCookingInfo(subItem, order);

                          return (
                            <div
                              key={subIdx}
                              className="flex flex-wrap items-center justify-between text-xs gap-x-2 gap-y-1 p-1.5 rounded-lg bg-background/60 dark:bg-muted/30 border border-border/40 hover:border-primary/30 transition-all"
                            >
                              {/* Left: Sub-item Status Badge + Qty + Name */}
                              <div className="flex items-center gap-1.5 min-w-0 flex-1 basis-36">
                                <ItemStatusPill status={subStatus} />
                                <span className="font-bold text-xs text-foreground shrink-0">{subItem.qty}×</span>
                                <span className="font-semibold text-foreground text-xs break-words leading-tight min-w-0">{subItem.name}</span>
                              </div>

                              {/* Right side: Individual Countdown Timer Pill for this deal dish */}
                              <div className="shrink-0">
                                <ItemTimerPill status={subStatus} cook={subCook} compact />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                const item = row.item;
                const itemStatus = row.status;
                const itemCook = row.cookInfo;

                return (
                  <div key={i} className="flex flex-wrap items-center justify-between text-xs gap-x-2 gap-y-1 p-1.5 rounded-lg bg-card border border-border/40 hover:border-primary/30 transition-all">
                    {/* Left: Status Badge + Qty + Name */}
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 basis-36">
                      <ItemStatusPill status={itemStatus} />
                      <span className="font-bold text-xs text-foreground shrink-0">{item.qty}×</span>
                      <span className="font-semibold text-foreground text-xs break-words leading-tight min-w-0">{item.name}</span>
                    </div>

                    {/* Right side: Countdown Timer */}
                    <div className="shrink-0">
                      <ItemTimerPill status={itemStatus} cook={itemCook} />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cooking Progress Bar for Preparing Orders */}
            {order.status === "preparing" && cookInfo && (
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className={cn("font-bold flex items-center gap-1", cookInfo.isOverdue ? "text-destructive" : cookInfo.remainingMin <= 2 ? statusTone("pending").text : statusTone("preparing").text)}>
                    <ChefHat className="h-3 w-3" />
                    {cookInfo.isOverdue ? `Overdue +${formatMinutes(cookInfo.elapsedMin - cookInfo.maxCookTime)}` : `${cookInfo.remainingMin}m left`}
                  </span>
                  <span className="text-muted-foreground font-mono">{cookInfo.maxCookTime}m max</span>
                </div>
                <Progress value={cookInfo.progress} className={cn("h-1.5 rounded-full", cookInfo.isOverdue && "[&>div]:bg-destructive", !cookInfo.isOverdue && cookInfo.progress > 75 && "[&>div]:bg-warning")} />
              </div>
            )}

            {/* Pending Status Info (Waiting for kitchen start) */}
            {order.status === "pending" && (
              <div className={cn("flex items-center justify-between text-[10px] px-2 py-1 rounded-md font-bold", statusTone("pending").badge)}>
                <span className="flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" /> In Queue
                </span>
                <span className="font-mono">{getElapsed(order)} wait</span>
              </div>
            )}

            {/* Footer: Payment Status + Quick Print Action (No Bill Amount) */}
            <div className="flex items-center justify-between pt-2 border-t border-border/40">
              <Badge variant="outline" className={cn(
                "text-[10px] font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5",
                paid ? statusTone("completed").badge : statusTone("pending").badge
              )}>
                {paid ? <CreditCard className="h-3 w-3" /> : <Banknote className="h-3 w-3" />}
                {paid ? (order.paymentMethod || "Paid") : "Payment Pending"}
              </Badge>

              <Button
                variant="outline"
                size="sm"
                className="h-9 px-3 text-[11px] font-semibold gap-1.5 text-muted-foreground hover:text-foreground border-border/60 hover:bg-muted rounded-lg"
                title="Print Slip"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenPrintModal(order);
                }}
              >
                <Printer className="h-3.5 w-3.5 text-primary" />
                <span>Print Slip</span>
              </Button>
            </div>

            {/* Action Button — an unpaid website pickup is paid (and handed over) on POS; the server refuses to complete it unpaid. */}
            {order.status === "ready" && isUnpaidWebsitePickup(order) && (
              <Button
                size="sm"
                variant="outline"
                disabled
                className="w-full h-10 text-xs font-semibold flex items-center justify-center gap-1.5 rounded-lg"
              >
                <Banknote className="h-3.5 w-3.5" /> Collect payment on POS first
              </Button>
            )}
            {order.status === "ready" && !isUnpaidWebsitePickup(order) && (
              <Button
                size="sm"
                disabled={updatingOrderId === order.id}
                onClick={(e) => { e.stopPropagation(); handleStatusUpdate(order.id, "completed"); }}
                className="w-full h-10 text-xs gradient-primary text-primary-foreground hover:opacity-90 font-bold shadow-xs flex items-center justify-center gap-1.5 rounded-lg transition-all"
              >
                {updatingOrderId === order.id ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Completing Order...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" /> Complete Order
                  </>
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-background flex flex-col overflow-hidden font-sans">
      {/* ════════════ HEADER BAR ════════════ */}
      <header className="h-14 bg-card border-b border-border/60 flex items-center justify-between px-4 sm:px-6 shrink-0 shadow-xs">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg hover:bg-muted" asChild>
            <Link to="/"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <Separator orientation="vertical" className="h-6" />
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg gradient-primary flex items-center justify-center shadow-xs">
              <BarChart3 className="h-4 w-4 text-primary-foreground" />
            </div>
            {/* Hidden on a phone, where it pushed the buttons off the screen. */}
            <div className="hidden lg:block">
              <h1 className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
                Order Status Console
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-primary/10 text-primary border border-primary/20">
                  <Sparkles className="h-2.5 w-2.5 mr-1" /> Live
                </span>
              </h1>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <AlertsBell />

          {/* Website orders are approved here: opens their inbox in place of the board. */}
          {canWebsite && (
            <button
              onClick={() => setShowWebsite((v) => !v)}
              aria-pressed={showWebsite}
              title={showWebsite ? "Back to the board" : "Website orders waiting for approval"}
              className={cn(
                "relative inline-flex items-center gap-2 h-10 pl-3 pr-2 rounded-lg border text-xs font-bold transition-all",
                showWebsite
                  ? "gradient-primary text-primary-foreground border-transparent shadow-md shadow-primary/25"
                  : websitePending > 0
                    ? "bg-primary/10 border-primary/50 text-primary hover:bg-primary/15"
                    : "bg-card border-border/70 text-muted-foreground hover:text-foreground hover:border-border"
              )}
            >
              <Globe className="h-4 w-4 shrink-0" />
              <span className="hidden whitespace-nowrap sm:inline">Website Orders</span>
              <span className={cn(
                "inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-bold",
                showWebsite ? "bg-white/20 text-primary-foreground" : websitePending > 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              )}>
                {websitePending}
              </span>
              {websiteRefundsDue.length > 0 && (
                <span
                  title="Online payments to refund from the Safepay dashboard"
                  className="inline-flex h-6 items-center justify-center rounded-md bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground"
                >
                  {websiteRefundsDue.length} refund{websiteRefundsDue.length === 1 ? '' : 's'}
                </span>
              )}
              {websitePending > 0 && !showWebsite && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-primary opacity-70 animate-ping motion-reduce:hidden" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-card" />
                </span>
              )}
            </button>
          )}

          {/* View Mode Switcher */}
          <div className="flex w-full items-center p-0.5 rounded-lg bg-muted/60 border border-border/60 shadow-sm sm:inline-flex sm:w-auto [&>button]:justify-center max-sm:[&>button]:grow max-sm:[&>button]:whitespace-nowrap max-sm:[&>button]:px-1.5">
            <button
              onClick={() => setViewMode("columns")}
              className={cn(
                "flex items-center gap-1.5 px-3 h-9 rounded-md text-xs font-bold transition-all",
                viewMode === "columns" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Columns className="h-3.5 w-3.5 text-primary" />
              <span className="hidden whitespace-nowrap lg:inline">Type Columns</span>
            </button>
            <button
              onClick={() => setViewMode("grid")}
              className={cn(
                "flex items-center gap-1.5 px-3 h-9 rounded-md text-xs font-bold transition-all",
                viewMode === "grid" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5 text-primary" />
              <span className="hidden whitespace-nowrap lg:inline">Grid View</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 bg-muted/30 px-2.5 py-1 rounded-lg border border-border/40">
            <Checkbox id="sound" checked={soundAlert} onCheckedChange={(v) => setSoundAlert(!!v)} />
            <Label htmlFor="sound" className="text-xs font-medium cursor-pointer flex items-center gap-1 text-muted-foreground">
              <Bell className="h-3.5 w-3.5 text-primary" /> Sound
            </Label>
          </div>

          <div className="hidden xl:flex items-center gap-2 bg-card border border-border/80 rounded-lg px-2.5 py-1 shadow-xs">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span className="text-xs font-mono font-bold text-foreground tracking-tight">
              {time.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          </div>
        </div>
      </header>

      {/* ════════════ TOP HERO STATUS CARDS (ALL ACTIVE + STATUSES) ════════════ */}
      <div className="px-4 sm:px-6 py-3 bg-card/60 border-b border-border/60 shrink-0">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 sm:gap-3 w-full">
          {(["active", "pending", "preparing", "ready", "completed"] as FilterStatus[]).map((statusKey) => {
            const cfg = statusConfig[statusKey];
            const Icon = cfg.icon;
            const count = statusCounts[statusKey];
            const isActive = !showWebsite && activeStatus === statusKey;

            return (
              <button
                key={statusKey}
                onClick={() => { setActiveStatus(statusKey); setShowWebsite(false); }}
                className={cn(
                  "p-2.5 sm:p-3 rounded-xl text-left border transition-all duration-150 relative overflow-hidden group cursor-pointer first:col-span-2 sm:first:col-span-1",
                  isActive
                    ? cfg.bgActive
                    : "bg-card hover:bg-card/90 border-border/60 text-muted-foreground"
                )}
              >
                <div className="flex items-center justify-between relative z-10">
                  <span className={cn("text-[11px] sm:text-xs font-semibold uppercase tracking-wide lg:tracking-wider", isActive ? cfg.text : "text-muted-foreground")}>
                    {cfg.label}
                  </span>
                  <div className={cn("hidden h-7 w-7 rounded-lg items-center justify-center transition-transform group-hover:scale-105 lg:flex", cfg.iconBg)}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>

                <div className="mt-1.5 flex items-baseline justify-between relative z-10">
                  {hasLoaded ? (
                    <span className={cn("text-2xl font-bold font-mono tracking-tight", isActive ? "text-foreground" : "text-foreground/80")}>
                      {count}
                    </span>
                  ) : (
                    <Skeleton className="h-7 w-10" />
                  )}
                  {isActive && (
                    <span className={cn("text-[9px] font-bold px-2 py-0.5 rounded-full sm:hidden lg:inline", cfg.pill)}>
                      Active Filter
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        {canWebsite && websitePending > 0 && !showWebsite && (
          <button
            onClick={() => setShowWebsite(true)}
            className="mt-3 w-full flex items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-left hover:bg-primary/15 transition-colors"
          >
            <span className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Globe className="h-4 w-4 text-primary shrink-0" />
              {websitePending} website order{websitePending === 1 ? "" : "s"} waiting for approval
            </span>
            <span className="text-xs font-bold text-primary whitespace-nowrap">Review</span>
          </button>
        )}
      </div>

      {/* ════════════ MAIN CONTENT AREA (FULL SCREEN WIDTH) ════════════ */}
      <main className="flex-1 overflow-y-auto lg:overflow-hidden p-4 sm:px-6 py-4 bg-muted/10 w-full">
        {showWebsite ? (
          /* ── WEBSITE ORDERS: accept / decline the ones waiting ── */
          <WebsiteOrdersInbox onClose={() => setShowWebsite(false)} />
        ) : !hasLoaded ? (
          /* ── FIRST-LOAD SKELETON (mirrors the columns / grid layout) ── */
          viewMode === "columns" ? (
            <div className="grid w-full grid-cols-1 gap-4 lg:h-full lg:grid-cols-3 lg:gap-6 lg:overflow-hidden">
              {orderColumns.map((col) => (
                <div key={col.key} className="flex flex-col lg:h-full bg-card rounded-2xl border border-border/70 overflow-hidden shadow-xs">
                  <div className="p-3.5 border-b border-border/60 bg-muted/30 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2.5">
                      <Skeleton className="h-8 w-8 rounded-lg" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-32" />
                        <Skeleton className="h-2.5 w-24" />
                      </div>
                    </div>
                    <Skeleton className="h-6 w-16 rounded-md" />
                  </div>
                  <div className="flex-1 overflow-hidden p-3 space-y-3">
                    <OrderCardSkeleton />
                    <OrderCardSkeleton />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="h-full overflow-hidden w-full pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3.5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <OrderCardSkeleton key={i} />
                ))}
              </div>
            </div>
          )
        ) : activeStatusOrders.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8">
            <div className="h-16 w-16 rounded-2xl bg-muted/40 flex items-center justify-center mb-3 border border-border/60">
              <ShoppingBag className="h-8 w-8 text-muted-foreground/75" />
            </div>
            <h2 className="text-base font-semibold text-foreground mb-1">No Orders Found</h2>
            <p className="text-xs text-muted-foreground max-w-sm">
              There are currently no <strong className="text-foreground uppercase">{activeStatus}</strong> orders.
            </p>
          </div>
        ) : viewMode === "columns" ? (
          /* ── MULTI-COLUMN LAYOUT BY ORDER TYPE (FULL WIDTH 3 COLUMNS) ── */
          <div className="grid w-full grid-cols-1 gap-4 lg:h-full lg:grid-cols-3 lg:gap-6 lg:overflow-hidden">
            {orderColumns.map((col) => {
              const colOrders = ordersByColumn[col.key] || [];
              const ColIcon = col.icon;
              const totalColSum = colOrders.reduce((s, o) => s + o.total, 0);

              return (
                <div key={col.key} className="flex flex-col lg:h-full bg-card rounded-2xl border border-border/70 overflow-hidden shadow-xs">
                  {/* Column Header */}
                  <div className="p-3.5 border-b border-border/60 bg-muted/30 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2.5">
                      <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center shrink-0", col.iconBg)}>
                        <ColIcon className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm text-foreground tracking-tight flex items-center gap-1.5">
                          {col.title}
                        </h3>
                        <p className="text-[10px] text-muted-foreground font-medium">{col.subtitle}</p>
                      </div>
                    </div>

                    <div className="text-right">
                      <Badge variant="outline" className={cn("text-xs font-semibold px-2 py-0.5 rounded-md gap-1", col.badgeBg)}>
                        <ColIcon className="h-3 w-3" />
                        {colOrders.length} Orders
                      </Badge>
                      <p className="text-[10px] font-mono font-bold text-muted-foreground mt-0.5">
                        Rs. {totalColSum.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Column Cards Vertical Scroll Container */}
                  <div className="grid flex-1 content-start items-start gap-3 p-3 custom-scrollbar sm:grid-cols-2 lg:grid-cols-1 lg:overflow-y-auto">
                    {colOrders.length === 0 ? (
                      <div className="col-span-full h-24 lg:h-40 flex flex-col items-center justify-center text-center p-4 border border-dashed border-border/50 rounded-xl">
                        <p className="text-xs font-bold text-muted-foreground">No {col.title} orders</p>
                        <p className="text-[10px] text-muted-foreground">in {activeStatus} state</p>
                      </div>
                    ) : (
                      colOrders.map((order) => renderOrderCard(order))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ── FULL GRID VIEW ── */
          <div className="lg:h-full lg:overflow-y-auto w-full lg:pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3.5">
              {activeStatusOrders.map((order) => renderOrderCard(order))}
            </div>
          </div>
        )}
      </main>

      {/* ════════════ BOTTOM KPI SUMMARY BAR ════════════ */}
      <footer className="bg-card border-t border-border/60 hidden sm:flex items-center justify-center gap-6 lg:gap-12 px-4 py-2.5 shrink-0 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
            <ShoppingBag className="h-3.5 w-3.5 text-primary" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Today's Orders</p>
            <p className="text-xs font-semibold text-foreground">{todayOrders.length} total orders</p>
          </div>
        </div>

        <Separator orientation="vertical" className="h-7" />

        <div className="flex items-center gap-2.5">
          <div className={cn("h-7 w-7 rounded-lg flex items-center justify-center", statusTone("completed").tile)}>
            <TrendingUp className="h-3.5 w-3.5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Today's Revenue</p>
            <p className="text-xs font-semibold text-foreground font-mono">Rs. {todayRevenue.toLocaleString()}</p>
          </div>
        </div>

        <Separator orientation="vertical" className="h-7" />

        <div className="flex items-center gap-2.5">
          <div className={cn("h-7 w-7 rounded-lg flex items-center justify-center", statusTone("pending").tile)}>
            <AlertCircle className="h-3.5 w-3.5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">Active Pending</p>
            <p className={cn("text-xs font-semibold font-mono", statusTone("pending").text)}>{statusCounts.pending}</p>
          </div>
        </div>

        <Separator orientation="vertical" className="h-7 hidden sm:block" />

        <div className="hidden sm:flex items-center gap-2.5">
          <div className={cn("h-7 w-7 rounded-lg flex items-center justify-center", statusTone("preparing").tile)}>
            <ChefHat className="h-3.5 w-3.5" />
          </div>
          <div>
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">In Kitchen</p>
            <p className={cn("text-xs font-semibold font-mono", statusTone("preparing").text)}>{statusCounts.preparing}</p>
          </div>
        </div>
      </footer>

      {/* ════════════ ORDER DETAIL DIALOG ════════════ */}
      <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
        <DialogContent className="max-w-lg w-[95vw] max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-2xl">
          {selectedOrder && (() => {
            const orderTone = statusTone(selectedOrder.status);
            const paid = isPaid(selectedOrder);

            return (
              <>
                <DialogHeader className="border-b pb-3">
                  <DialogTitle className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xl tracking-tight text-foreground">{selectedOrder.orderNumber}</span>
                      <Badge variant="outline" className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-primary/15 text-primary border border-primary/20">
                        {selectedOrder.type}
                      </Badge>
                    </div>
                    <Badge variant="outline" className={cn("text-xs font-semibold rounded-full px-3 py-1", orderTone.badge)}>
                      {orderTone.label || selectedOrder.status}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="sr-only">Detailed breakdown of order items and statuses</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 text-sm pt-2">
                  {/* Detailed Customer & Order Info Box */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs bg-muted/40 rounded-xl p-3.5 border border-border/50">
                    <p><span className="text-muted-foreground">Order Time:</span> <strong className="text-foreground">{selectedOrder.time || getElapsed(selectedOrder)}</strong></p>
                    <p><span className="text-muted-foreground">Customer:</span> <strong className="text-foreground">{selectedOrder.customer}</strong></p>
                    <p><span className="text-muted-foreground">Phone:</span> <strong className="text-foreground">{selectedOrder.phone || "—"}</strong></p>
                    {selectedOrder.staff && (
                      <p><span className="text-muted-foreground">Staff:</span> <strong className="text-foreground">{selectedOrder.staff}</strong></p>
                    )}
                    {selectedOrder.tableNumber && (
                      <p><span className="text-muted-foreground">Table:</span> <strong className="text-primary font-semibold">#{selectedOrder.tableNumber}</strong></p>
                    )}
                    <GiftNote className="col-span-2" name={(selectedOrder as any).giftRecipientName} phone={(selectedOrder as any).giftRecipientPhone} message={(selectedOrder as any).giftMessage} />
                    {selectedOrder.deliveryAddress && (
                      <div className="col-span-2 flex flex-col items-start gap-1">
                        <p><span className="text-muted-foreground">Address:</span> <strong className="text-foreground">{selectedOrder.deliveryAddress}</strong></p>
                        {orderMapsUrl({ lat: selectedOrder.deliveryLat, lng: selectedOrder.deliveryLng, address: selectedOrder.deliveryAddress }) && (
                          <div className="flex items-center gap-2">
                            <a
                              href={orderMapsUrl({ lat: selectedOrder.deliveryLat, lng: selectedOrder.deliveryLng, address: selectedOrder.deliveryAddress })!}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-info hover:underline">
                              <Navigation className="h-3 w-3" /> Open in Maps <ArrowUpRight className="h-3 w-3" />
                            </a>
                            {hasLivePoint({ lat: selectedOrder.deliveryLat, lng: selectedOrder.deliveryLng }) && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 px-1.5 py-0.5 rounded-full">
                                <LocateFixed className="h-3 w-3" /> Live
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <p>
                      <span className="text-muted-foreground">Payment Status:</span>{" "}
                      {paid
                        ? <strong className={cn("font-semibold", statusTone("completed").text)}>{selectedOrder.paymentMethod}</strong>
                        : <strong className={cn("font-semibold", statusTone("pending").text)}>Unpaid</strong>
                      }
                    </p>
                    {selectedOrder.advancePayment > 0 && (
                      <p><span className="text-muted-foreground">Advance Paid:</span> <strong className="text-foreground font-semibold">Rs. {selectedOrder.advancePayment.toLocaleString()}</strong></p>
                    )}
                  </div>

                  <Separator />

                  {/* Items Table */}
                  <div className="rounded-xl border border-border/60 overflow-hidden">
                    <Table>
                      <TableHeader className="bg-muted/60">
                        <TableRow>
                          <TableHead className="text-xs font-bold">Item Description</TableHead>
                          <TableHead className="text-xs font-bold text-center">Status</TableHead>
                          <TableHead className="text-xs font-bold text-center">Qty</TableHead>
                          <TableHead className="text-xs font-bold text-right">Price</TableHead>
                          <TableHead className="text-xs font-bold text-right">Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groupOrderItemsForStatusBoard(selectedOrder).map((row, i) => {
                          if (row.kind === "deal") {
                            return (
                              <Fragment key={row.dealKey || i}>
                                <TableRow className="bg-primary/[0.04] hover:bg-primary/[0.07] font-bold border-b border-border/60">
                                  <TableCell className="text-xs py-2">
                                    <div className="flex items-center gap-1.5">
                                      <Badge variant="outline" className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider shrink-0 gap-0.5">
                                        <Gift className="h-2.5 w-2.5" /> Deal
                                      </Badge>
                                      <span className="font-semibold text-foreground">{row.dealName}</span>
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-xs text-center py-2">
                                    <ItemStatusBadge status={row.status} />
                                  </TableCell>
                                  <TableCell className="text-xs font-bold text-center py-2">1</TableCell>
                                  <TableCell className="text-xs font-mono text-right py-2">Rs. {Math.round(row.gross).toLocaleString()}</TableCell>
                                  <TableCell className="text-xs font-mono font-bold text-right py-2">Rs. {Math.round(row.netTotal).toLocaleString()}</TableCell>
                                </TableRow>
                                {row.items.map((sub, subIdx) => {
                                  const subStatus = getItemKitchenStatus(sub, selectedOrder);
                                  return (
                                    <TableRow key={subIdx} className="bg-muted/10 hover:bg-muted/20 border-b border-border/30 text-muted-foreground">
                                      <TableCell className="text-xs py-1.5 pl-6">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-primary font-mono text-[10px]">•</span>
                                          <span className="text-foreground/90 font-medium">{sub.name}</span>
                                        </div>
                                      </TableCell>
                                      <TableCell className="text-xs text-center py-1.5">
                                        <span className={cn(
                                          "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase",
                                          statusTone(subStatus).text
                                        )}>
                                          {subStatus}
                                        </span>
                                      </TableCell>
                                      <TableCell className="text-xs font-medium text-center py-1.5">{sub.qty}</TableCell>
                                      <TableCell className="text-xs font-mono text-right py-1.5 text-muted-foreground">—</TableCell>
                                      <TableCell className="text-xs font-mono text-right py-1.5 text-muted-foreground">—</TableCell>
                                    </TableRow>
                                  );
                                })}
                              </Fragment>
                            );
                          }

                          const item = row.item;
                          const itemStatus = row.status;
                          return (
                            <TableRow key={item.id || i} className="hover:bg-muted/30">
                              <TableCell className="text-xs font-semibold py-2">
                                <div className="flex items-center gap-1.5">
                                  {(() => {
                                    const StatusIcon = ITEM_STATUS_ICON[itemStatus];
                                    return <StatusIcon className={cn("h-4 w-4 shrink-0", statusTone(itemStatus).text)} />;
                                  })()}
                                  <span>{item.name}</span>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-center py-2">
                                <ItemStatusBadge status={itemStatus} />
                              </TableCell>
                              <TableCell className="text-xs font-bold text-center py-2">{item.qty}</TableCell>
                              <TableCell className="text-xs font-mono text-right py-2">Rs. {Math.round(item.price).toLocaleString()}</TableCell>
                              <TableCell className="text-xs font-mono font-bold text-right py-2">Rs. {Math.round((item.price * item.qty) - (item.discount || 0)).toLocaleString()}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Totals Summary */}
                  <div className="bg-muted/30 rounded-xl p-3 space-y-1.5 text-xs border border-border/40">
                    <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono font-semibold">Rs. {Number(selectedOrder.subtotal).toLocaleString()}</span></div>
                    {selectedOrder.discount > 0 && (
                      <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="font-mono font-semibold text-destructive">-Rs. {Number(selectedOrder.discount).toLocaleString()}</span></div>
                    )}
                    <div className="flex justify-between"><span className="text-muted-foreground">Tax</span><span className="font-mono font-semibold">Rs. {Number(selectedOrder.tax).toLocaleString()}</span></div>
                    <Separator className="my-1" />
                    <div className="flex justify-between font-semibold text-base pt-0.5">
                      <span>Total Amount</span>
                      <span className="text-primary font-mono">Rs. {selectedOrder.total.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <DialogFooter className="flex-col sm:flex-row gap-2 pt-3 border-t">
                  <Button
                    variant="outline"
                    className="w-full sm:w-auto rounded-xl font-bold gap-1.5"
                    onClick={() => handleOpenPrintModal(selectedOrder)}
                  >
                    <Printer className="h-4 w-4 text-primary" /> Print Slip
                  </Button>

                  <Button variant="outline" className="w-full sm:w-auto rounded-xl font-bold" onClick={() => setSelectedOrder(null)}>Close Window</Button>

                  {selectedOrder.status === "ready" && (
                    <Button
                      disabled={updatingOrderId === selectedOrder.id}
                      className="w-full sm:w-auto h-10 gradient-primary text-primary-foreground hover:opacity-90 font-semibold rounded-xl shadow-md flex items-center justify-center gap-1.5"
                      onClick={() => handleStatusUpdate(selectedOrder.id, "completed")}
                    >
                      {updatingOrderId === selectedOrder.id ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin mr-1" /> Completing Order...
                        </>
                      ) : (
                        <>
                          <Check className="h-4 w-4 mr-1.5" /> Mark Completed
                        </>
                      )}
                    </Button>
                  )}
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ── Order Placed Print Modal (KOT, Bill, Dual Print) ── */}
      <OrderPlacedPrintModal
        open={showOrderPlacedModal}
        onOpenChange={setShowOrderPlacedModal}
        slipData={placedOrderSlip}
      />
    </div>
  );
};

export default OrderStatusBoard;
