import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import type { OrderItem, Order, OrderType, CustomerType, OrderModificationLog } from "@/data/mock-data";
import { orderService, type OrderRecord, type OrderCouponPreview } from "@/services/order.service";
import { isOnline, useIsOnline } from "@/lib/connectivity";
import { loyaltyService, type RewardView } from "@/services/loyalty.service";
import { maxRedeemablePoints, rupeesForPoints } from "@/lib/loyalty";
import { cancellationRequestService, type CancellationRequestRecord } from "@/services/cancellationRequest.service";
import { menuService, type RecipeIngredient } from "@/services/menu.service";
import { calculateFoodAvailability, isFullyOutOfStock, DEFAULT_LOW_STOCK_ALERT } from "@/utils/foodAvailability";
import { customerService, type CustomerRecord } from "@/services/customer.service";
import { userService } from "@/services/user.service";
import { settingsService, type SettingsRecord } from "@/services/settings.service";
import { stockService, type ProductionStockRecord } from "@/services/stock.service";
import { inventoryService, type IngredientRecord } from "@/services/inventory.service";
import { warehouseService, type WarehouseStockRecord } from "@/services/warehouse.service";
import { shiftService, type ShiftRecord } from "@/services/shift.service";
import { deliveryService, type RiderRecord } from "@/services/delivery.service";
import { tableService, type TableRecord } from "@/services/table.service";
import { reservationService, type Reservation as ReservationRecord } from "@/services/reservation.service";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { useOrderEvents } from "@/hooks/use-order-events";
import { useTableEvents } from "@/hooks/use-table-events";
import { useReservationEvents } from "@/hooks/use-reservation-events";
import { useSelfMutationGuard } from "@/hooks/use-self-mutation-guard";
import { useQuery } from "@tanstack/react-query";
import { cashSettlementService } from "@/services/cashSettlement.service";
import { getSocket } from "@/lib/socket";
import { useModuleEvents } from "@/hooks/use-module-events";
import { Search, Plus, Minus, X, ShoppingCart, FileText, Printer, ArrowLeft, Trash2, User, Users, MapPin, Phone, Flame, Check, CreditCard, Banknote, Smartphone, RotateCcw, Download, ClipboardList, AlertTriangle, UtensilsCrossed, CalendarClock, Calendar, Timer, ChefHat, Tag, Zap, History, Monitor, BookOpen, StickyNote, Eye, Building2, Crown, CircleAlert, Bell, DollarSign, Package, Ban, Truck, ShoppingBag, Utensils, AlertCircle, CheckCircle2, Clock, Loader2, Wallet, Info, Coins, Layers, Gift, Percent, Receipt, Wrench, Menu, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { statusTone } from "@/lib/statusTone";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";
import { DatePicker } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";
import { toast } from "sonner";
import { Link, useNavigate } from "react-router-dom";
import { NavDrawer } from "@/components/layout/NavDrawer";
import { cn, formatPakistaniPhone, isValidPakistaniPhone } from "@/lib/utils";
import { api, ApiError } from "@/services/api";
import { generateInvoicePDF } from "@/lib/generate-invoice-pdf";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import type { Shift } from "@/contexts/DataContext";
import { getRiderCollectAmount } from "@/utils/deliveryPayment";
import { dealService, type DealRecord, type DealOptionItemRecord } from "@/services/deal.service";
import { itemDealDiscount, itemDealLabel, isDealLive, isDealAvailableForChannel, dealChannelPrice, dealChannelPercent, allocateDealDiscount, dealBogoSides, dealBogoSideMode, dealBogoOptionGroups, capFreeUnitPrice, type DealOptionItemForBogo } from "@/lib/deals";
import { OrderPlacedPrintModal, type PlacedOrderSlipData } from "@/components/pos/OrderPlacedPrintModal";
import { WebsitePickupPaymentDialog, type PickupPaymentOrder } from "@/components/pos/WebsitePickupPaymentDialog";
import { isCollectablePickup } from "@/lib/websitePickup";
import { isPaidOnline } from "@/lib/onlinePayment";
import { partialCancelTotals, cancelRefundMethodFor } from "@/lib/cancelRequest";
import { advanceMethodOf, buildPaymentMethodString, parseNetParts, settledPaymentMethod, settlePaymentEntries, splitTotal } from "@/lib/paymentSplit";
import { useMealTimes } from "@/hooks/useMealTimes";
import { isServedAt, servingLabel, pktMinuteNow, formatMealHours } from "@/lib/mealTime";
import { orderBelongsToCustomer } from "@/lib/customerOrders";

interface CartItem extends OrderItem {
  modifiers?: string[];
  modifierIds?: { modifierId: string; qty: number }[];
  cookingTime?: number;
  notes?: string;
  menuItemId?: string;
  variantId?: string | null;
  /** Set when this line came from a Deal — deal.revalidate.ts re-derives the
   *  real price/discount for every deal-tagged line server-side, so these
   *  only carry enough for the server to find the right deal/lines to
   *  re-verify; the price/discount stored here are a client-side preview. */
  dealId?: string | null;
  dealName?: string | null;
  /** Groups the several OrderItem rows one deal redemption produces. */
  dealLineId?: string | null;
  /** Customizable only — which option group this pick came from. */
  dealGroupId?: string | null;
  /** Buy X Get Y only — which side of the offer this line is. */
  dealRole?: "buy" | "get" | null;
  /** A free item bought with points: shown at Rs. 0. Only its id is sent; the server adds the line. */
  rewardId?: string;
  rewardPoints?: number;
}

/** Resolve modifier selling price for a menu item (supports variantConfig, sellingPrice, and base price fallback) */
function resolveModifierPrice(mod: any, selectedVariantId?: string | null): number {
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
}

/** Resolve price based on order type — falls back to base `price` */
function resolvePrice(target: any, orderType: string): number {
  if (!target) return 0;
  const map: Record<string, string> = {
    "Dine In": "dineInPrice",
    "Take Away": "takeAwayPrice",
    "Delivery": "deliveryPrice",
    "Foodpanda": "foodpandaPrice",
  };
  const key = map[orderType];
  if (key && target[key] != null) return Number(target[key]);
  return Number(target.price ?? 0);
}

type StatusTileKey = "pending" | "preparing" | "ready" | "completed";

// Hover tint per status, kept literal so Tailwind picks the classes up. The active look comes from statusTone().tile.
const STATUS_TILE_HOVER: Record<StatusTileKey, string> = {
  pending: "hover:bg-warning/10 hover:text-warning",
  preparing: "hover:bg-info/10 hover:text-info",
  ready: "hover:bg-success/10 hover:text-success",
  completed: "hover:bg-success/10 hover:text-success",
};

/** Status filter tile shared by the Order Status and Kitchen Display sheets, so both stay on the canonical status colors. */
function StatusFilterTile({ status, label, icon: Icon, count, active, onClick }: {
  status: StatusTileKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  const tone = statusTone(status);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "p-2 sm:p-3 rounded-2xl border text-center transition-all cursor-pointer flex sm:flex-col items-center justify-between sm:justify-center gap-1.5 font-bold",
        active
          ? cn(tone.tile, "font-semibold ring-1 ring-current shadow-md scale-[1.02]")
          : cn("bg-muted/40 border-border/70 text-muted-foreground", STATUS_TILE_HOVER[status])
      )}
    >
      <div className={cn("flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider", tone.text)}>
        <Icon className="h-3.5 w-3.5" /> {label}
      </div>
      <span className={cn("text-xl font-bold", tone.text)}>{count}</span>
    </button>
  );
}

interface DraftOrder {
  id: string;
  items: CartItem[];
  customer: string;
  orderType: OrderType;
  tableNumber?: number;
  deliveryAddress?: string;
  phone?: string;
  createdAt: Date;
}

interface PaymentEntry {
  id: string;
  method: string;
  amount: number;
}

const orderTypes: OrderType[] = ["Dine In", "Take Away", "Delivery"];

// One accent, not four — the deal card grid's format tag is icon+label only,
// matching Deals.tsx's admin list. promo_code/min_spend are excluded from
// sellableDeals so they never need a badge here.
const dealFormatBadge: Record<Exclude<DealRecord["type"], "promo_code" | "min_spend">, { icon: typeof Package; label: string }> = {
  combo: { icon: Package, label: "Fixed Bundle" },
  option_combo: { icon: Layers, label: "Customizable" },
  percentage: { icon: Percent, label: "% Discount" },
  buy_x_get_y: { icon: Gift, label: "Buy X Get Y" },
};
// tableNumbers kept as fallback; backend tables loaded at runtime

const getPaymentIcon = (methodName: string) => {
  const name = methodName.toLowerCase();
  if (name.includes("cash")) return Banknote;
  if (name.includes("card") || name.includes("bank") || name.includes("hbl") || name.includes("visa") || name.includes("master")) return CreditCard;
  if (name.includes("phone") || name.includes("mobile") || name.includes("jazz") || name.includes("paisa") || name.includes("easypaisa")) return Smartphone;
  return CreditCard;
};

const quickDenominations = [100, 200, 500, 1000, 2000, 5000];

// Roles that can populate the "Waiter" (serving staff) selector — Waiters only.
const WAITER_ASSIGNMENT_ROLES = ['Waiter', 'waiter'];
// Cancellation-request "Send Approval Request To" — only branch admin and manager can approve.
const CANCEL_APPROVER_ROLES = ['Admin', 'Manager'];
// Cancellation-request "Responsible Person" — rank-and-file staff only, never a
// manager/admin (those are the approver pool above, kept mutually exclusive).
const CANCEL_RESPONSIBLE_ROLES = ['Cashier', 'Kitchen Staff', 'Kitchen Manager', 'Waiter'];

const POS = () => {
  const { orders: localOrdersData, customers: customersList, foodMenuItems: localFoodMenuItems, foodCategories: localFoodCategories, modifiers: localModifiers, kitchens: localKitchens, ingredients, addItem, updateItem: updateDataItem, shifts, settings, riders: deliveryRiders, updateSettings } = useData();
  const { user, hasPermission, logout } = useAuth();
  const navigate = useNavigate();
  const { markMine, isLikelyOwnEcho } = useSelfMutationGuard();

  // ── API data state (overrides localStorage) ──
  const [apiOrders, setApiOrders] = useState<any[]>([]);
  const [apiMenuItems, setApiMenuItems] = useState<any[]>([]);
  const [apiCategories, setApiCategories] = useState<any[]>([]);
  const [apiModifiers, setApiModifiers] = useState<any[]>([]);
  const [apiKitchens, setApiKitchens] = useState<any[]>([]);
  const [apiCustomers, setApiCustomers] = useState<CustomerRecord[]>([]);
  const [apiStaff, setApiStaff] = useState<any[]>([]);
  const [apiApprovers, setApiApprovers] = useState<any[]>([]);
  const [apiResponsibleStaff, setApiResponsibleStaff] = useState<any[]>([]);
  const [apiSettings, setApiSettings] = useState<SettingsRecord | null>(null);
  const [apiLowStockItems, setApiLowStockItems] = useState<IngredientRecord[]>([]);
  const [apiReservations, setApiReservations] = useState<ReservationRecord[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Order ids with a cancellation request I've filed that's still pending — the
  // per-order gate that keeps a filed order's "Cancel" button locked without
  // touching every other order's (each order's request state is independent).
  const [myPendingCancelOrderIds, setMyPendingCancelOrderIds] = useState<Set<string>>(new Set());

  // Cash Hub / Active balance for logged in user
  const [showCashHeldDialog, setShowCashHeldDialog] = useState(false);
  const { data: myActiveCash, refetch: refetchActiveCash } = useQuery({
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
      refetchActiveCash();
    }
  };

  useModuleEvents(["cashSettlement:created", "order:created", "order:updated", "delivery:status_updated"], refetchMyActiveCash);
  // Fallback behind the subscription above — every event that moves this
  // cashier's uncleared-cash figure is already pushed (matches WaiterPanel).
  useVisiblePolling(refetchMyActiveCash, 300_000);

  // Prefer API settings; fall back to localStorage settings
  const effectiveSettings = apiSettings ?? settings;
  const taxRate = ((effectiveSettings?.taxRate ?? 16) as number) / 100;

  // Normalize an API OrderRecord to match the mock Order field names
  const normalizeApiOrder = useCallback((o: OrderRecord): any => ({
    ...o,
    customer: o.customerName || 'Walk-in',
    staff: o.acceptedByName || o.staffName || '',
    phone: o.phone || '',
    date: o.date ? new Date(o.date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
    time: o.time || '',
    items: (o.items || []).map((i: any) => ({
      ...i,
      id: i.id,
      name: i.name,
      price: Number(i.price),
      qty: i.qty,
      discount: Number(i.discount),
      modifiers: i.modifiers || [],
      cookingTime: i.cookingTime || 0,
      notes: i.notes || '',
      status: i.status ?? 'active',
    })),
    subtotal: Number(o.subtotal),
    discount: Number(o.discount),
    tax: Number(o.tax),
    deliveryFee: Number(o.deliveryFee),
    total: Number(o.total),
    advancePayment: Number(o.advancePayment),
    tableNumber: o.tableNumber ?? undefined,
    deliveryAddress: o.deliveryAddress ?? undefined,
  }), []);

  const allOrdersData: Order[] = apiOrders.length > 0 ? apiOrders : localOrdersData;

  // Normalized menu items: convert category object → string, ensure all prices are numbers
  const foodMenuItems = useMemo(() => {
    const source = apiMenuItems.length > 0 ? apiMenuItems : localFoodMenuItems;
    return source.map((item: any) => ({
      ...item,
      category: typeof item.category === 'object' && item.category !== null
        ? item.category.name || ''
        : item.category || '',
      price: Number(item.price),
      variants: (item.variants || []).map((v: any) => ({
        ...v,
        price: Number(v.price),
      })),
      recipes: item.recipes || [],
    }));
  }, [apiMenuItems, localFoodMenuItems]);

  const foodCategories = apiCategories.length > 0 ? apiCategories : localFoodCategories;
  const modifiers = useMemo(() => {
    const src = apiModifiers.length > 0 ? apiModifiers : localModifiers;
    return src.map((m: any) => ({ ...m, price: Number(m.price) }));
  }, [apiModifiers, localModifiers]);
  // Normalize kitchens: API uses assignedCategories, mock uses categories
  const kitchens = useMemo(() => {
    const source = apiKitchens.length > 0 ? apiKitchens : localKitchens;
    return source.map((k: any) => ({
      ...k,
      categories: k.categories ?? k.assignedCategories ?? [],
      assignedCategories: k.assignedCategories ?? k.categories ?? [],
    }));
  }, [apiKitchens, localKitchens]);

  const loadApiOrders = useCallback(async () => {
    try {
      const { data } = await orderService.getOrders({ limit: 200 });
      setApiOrders(data.map(normalizeApiOrder));
    } catch {
      // fallback to localOrdersData
    }
  }, [normalizeApiOrder]);

  // Which of MY orders already have a pending cancellation request — so the "Cancel"
  // button only locks for that specific order, not every order in the list.
  const loadMyPendingCancellations = useCallback(async () => {
    try {
      const requests = await cancellationRequestService.list({ status: "pending" });
      setMyPendingCancelOrderIds(new Set(requests.map(r => r.orderId)));
    } catch {
      // non-critical — worst case the button stays enabled and a duplicate request 400s
    }
  }, []);

  useEffect(() => {
    // Load all data from API on mount
    loadApiOrders();
    loadMyPendingCancellations();
    menuService.getMenuItems({ limit: 500 }).then(data => setApiMenuItems(data)).catch(() => {});
    menuService.getCategories('active').then(data => setApiCategories(data)).catch(() => {});
    menuService.getModifiers().then(data => setApiModifiers(data)).catch(() => {});
    orderService.getKitchens().then(data => setApiKitchens(data)).catch(() => {});
    customerService.getCustomers({ limit: 500 }).then(res => setApiCustomers(res.data)).catch(() => {});
    // getStaffPicker (not getUsers) — accessible to every POS-facing role, not just
    // Manager+, so Cashier/Waiter/Floor Manager can populate this dropdown too. This one
    // powers the "Waiter" (serving staff) selector only — the cancellation-request
    // approver/responsible-person pickers are fetched per-order (see the Cancel button
    // below), scoped to that specific order's outlet.
    userService.getStaffPicker(WAITER_ASSIGNMENT_ROLES).then(staffList => {
      setApiStaff(staffList);
      if (staffList.length > 0) {
        setSelectedStaff(prev => {
          const match = staffList.find(s => s.name === prev);
          // Not a waiter (an Admin, say): leave the box empty rather than pick the first person.
          return match ? match.name : "";
        });
      }
    }).catch(() => {});
    settingsService.getSettings().then(s => {
      setApiSettings({ ...s, taxRate: Number(s.taxRate) });
      updateSettings({
        restaurantName: s.restaurantName || "",
        phone: s.phone || "",
        email: s.email || "",
        currency: s.currency || "Rs.",
        taxName: s.taxName || "GST",
        taxRate: Number(s.taxRate ?? 16),
        address: s.address || "",
        receiptHeader: s.receiptHeader || "",
        tableManagement: s.tableManagement,
        onlineOrders: s.onlineOrders,
        paymentMethods: s.paymentMethods,
      });
    }).catch(() => {});
    inventoryService.getIngredients({ status: 'active', lowStock: true }).then(data => setApiLowStockItems(data)).catch(() => {});
    reservationService.getAll({ upcoming: true }).then(data => setApiReservations(data)).catch(() => {});
  }, [loadApiOrders, loadMyPendingCancellations]);

  const loadApiReservations = useCallback(() => {
    reservationService.getAll({ upcoming: true }).then(data => setApiReservations(data)).catch(() => {});
  }, []);

  // Refresh orders and reservations on real-time push (instant), plus a 60s visibility-gated safety
  // poll so a backgrounded tab stops querying and lets the DB idle (saves CU-hrs).
  useOrderEvents(loadApiOrders);
  useReservationEvents(loadApiReservations);
  // Safety nets behind the two subscriptions above, stretched from 60s to 3
  // minutes: a POS terminal sits open all day, and at 60s these two alone were
  // ~120 requests an hour of duplicated work on top of the push events.
  useVisiblePolling(loadApiOrders, 180_000);
  useVisiblePolling(loadApiReservations, 180_000);

  // Friendly toast for changes pushed from elsewhere (another cashier, waiter, kitchen) —
  // suppressed for a few seconds after this client's own writes (see markMine() calls above)
  // so it doesn't double up with the specific success toast that action already shows. Order
  // events aren't outlet-room-scoped server-side (unlike table/reservation), so they're also
  // filtered to this outlet here.
  useEffect(() => {
    const socket = getSocket();
    const onOrderCreated = (payload: OrderRecord) => {
      if (isLikelyOwnEcho()) return;
      if (payload.outletId && payload.outletId !== user?.outletId) return;
      toast.info(`New order — ${payload.tableNumber ? `Table ${payload.tableNumber}` : payload.type} (#${payload.orderNumber})`);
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
    const onReservationCreated = (payload: ReservationRecord) => {
      if (isLikelyOwnEcho()) return;
      toast.info(`New reservation: ${payload.customerName} — ${payload.date} at ${payload.time}`);
    };
    const onReservationUpdated = (payload: ReservationRecord) => {
      if (isLikelyOwnEcho()) return;
      toast.info(`Reservation for ${payload.customerName} updated — now ${payload.status}`);
    };
    socket.on("order:created", onOrderCreated);
    socket.on("order:updated", onOrderUpdated);
    socket.on("table:updated", onTableUpdated);
    socket.on("reservation:created", onReservationCreated);
    socket.on("reservation:updated", onReservationUpdated);
    return () => {
      socket.off("order:created", onOrderCreated);
      socket.off("order:updated", onOrderUpdated);
      socket.off("table:updated", onTableUpdated);
      socket.off("reservation:created", onReservationCreated);
      socket.off("reservation:updated", onReservationUpdated);
    };
  }, [isLikelyOwnEcho, user?.outletId]);

  // Let the staff member who requested a cancellation know the outcome as soon as
  // the approver reviews it — otherwise the request dialog just closes on submit
  // with no later feedback on accept/reject. Also keeps myPendingCancelOrderIds (the
  // per-order "Cancel" lock) in sync: add the order when MY request is created, drop
  // it the moment it's approved/rejected — so only that one order is ever locked,
  // and it unlocks again if rejected (letting a fresh cancellation be filed).
  useEffect(() => {
    const socket = getSocket();
    const createdHandler = (payload: CancellationRequestRecord) => {
      if (payload.status !== "pending") return;
      setMyPendingCancelOrderIds(prev => new Set(prev).add(payload.orderId));
    };
    const updatedHandler = (payload: CancellationRequestRecord) => {
      if (payload.status === "pending") return;
      setMyPendingCancelOrderIds(prev => {
        if (!prev.has(payload.orderId)) return prev;
        const next = new Set(prev);
        next.delete(payload.orderId);
        return next;
      });
      if (payload.requestedById === user?.id) {
        if (payload.status === "approved") {
          toast.success(`Order ${payload.order?.orderNumber ?? ""} cancellation approved by ${payload.reviewedBy?.name ?? "approver"}`);
        } else {
          toast.error(`Order ${payload.order?.orderNumber ?? ""} cancellation rejected${payload.reviewNote ? `: ${payload.reviewNote}` : ""}`);
        }
      }
    };
    socket.on("cancellationRequest:created", createdHandler);
    socket.on("cancellationRequest:updated", updatedHandler);
    return () => {
      socket.off("cancellationRequest:created", createdHandler);
      socket.off("cancellationRequest:updated", updatedHandler);
    };
  }, [user?.id]);

  // NOTE: An effect here used to load an order out of `location.state`
  // (`{ loadOrderId, paymentOnly }`) so a manager could collect payment on an
  // existing order from Order Monitor. Nothing has navigated here with that
  // state for a long time — Order Monitor renders no such button — so the
  // effect, and the `paymentOnlyMode` branch it fed, were unreachable dead
  // code and were removed (2026-08-28). Pay Bill on the Waiter Panel is the
  // live payment path. If this is ever rebuilt, it must display the order's
  // STORED subtotal/discount/total rather than re-deriving them from the cart:
  // the order-level deal that was applied at creation may no longer be the one
  // that would apply today, so a re-derived figure can disagree with what the
  // customer was actually charged.

  // Update order status via API + optimistic local update
  const handleOrderStatusUpdate = useCallback(async (id: string, status: string) => {
    // Record the exact moment an order is accepted into "preparing"
    if (status === "preparing") {
      posPreparingAtMap.current[id] = Date.now();
    }
    setApiOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
    try {
      await orderService.updateOrderStatus(id, status);
    } catch {
      // revert on failure
      loadApiOrders();
    }
  }, [loadApiOrders]);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeCategory, setActiveCategory] = useState("All");
  // Meal times (Settings → Website → Meal times): a dish outside its meal's time can't be sold.
  const mealTimes = useMealTimes();
  const [activeMeal, setActiveMeal] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [orderType, setOrderType] = useState<OrderType>("Dine In");
  const [selectedRunningOrder, setSelectedRunningOrder] = useState<string | null>(null);
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);

  // Customer Selection
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerAdd, setShowCustomerAdd] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: "", phone: "", email: "", address: "", customerType: "walk-in" as string });

  // Table & Delivery
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [dineInGuests, setDineInGuests] = useState<number>(2);
  const [backendTables, setBackendTables] = useState<TableRecord[]>([]);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryPhone, setDeliveryPhone] = useState("");
  const [rider, setRider] = useState("Self Pickup");
  const [selectedRiderId, setSelectedRiderId] = useState<string>("");
  const [apiRiders, setApiRiders] = useState<RiderRecord[]>([]);

  // Modifiers
  const [showModifiers, setShowModifiers] = useState(false);
  const [pendingItem, setPendingItem] = useState<typeof foodMenuItems[0] | null>(null);
  const [selectedModifierQtys, setSelectedModifierQtys] = useState<Record<string, number>>({});
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string | null>(null);

  /** One shared confirm dialog for the cart's destructive actions (clearing a
   *  loaded order, replacing a dirty cart). POS is tablet-first and themed
   *  dark; `window.confirm` renders an unstyled OS box that says
   *  "localhost:8080 says", which looks broken on a till screen and can't be
   *  themed or touch-sized. Every other confirm in this app is an
   *  AlertDialog — this matches. */
  const [confirmPrompt, setConfirmPrompt] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Discounts
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [redeemPoints, setRedeemPoints] = useState(0);

  // Order-level deal (Promo Code / Minimum Spend). createOrder resolves one of
  // these server-side on EVERY order, whether POS asks for it or not — so POS
  // has to preview it, or the screen, the printed receipt and the cash
  // actually collected would all be the pre-discount figure while the saved
  // order is discounted (a Rs. 200 hole in the drawer, per qualifying order).
  const [dealPreview, setDealPreview] = useState<OrderCouponPreview | null>(null);

  // Dialogs
  const [showConfirmOrder, setShowConfirmOrder] = useState(false);
  const [showInvoice, setShowInvoice] = useState(false);
  const [showKOT, setShowKOT] = useState(false);
  const [kotOrderNumber, setKotOrderNumber] = useState("");
  const [kotItems, setKotItems] = useState<CartItem[]>([]);
  const [kotOrderType, setKotOrderType] = useState<OrderType>("Dine In");
  const [kotTableNumber, setKotTableNumber] = useState<number | null>(null);
  const [kotStaffName, setKotStaffName] = useState("");
  const [showFinalizeSale, setShowFinalizeSale] = useState(false);
  const [showOrderPlacedModal, setShowOrderPlacedModal] = useState(false);
  const [placedOrderSlip, setPlacedOrderSlip] = useState<PlacedOrderSlipData | null>(null);

  // Finalize Sale state
  const [finalizeMethod, setFinalizeMethod] = useState("Cash");
  const [givenAmount, setGivenAmount] = useState(0);
  const [paymentEntries, setPaymentEntries] = useState<PaymentEntry[]>([]);
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splitMethod, setSplitMethod] = useState("Cash");
  const [splitAmount, setSplitAmount] = useState<number>(0);
  const [sendSMS, setSendSMS] = useState(false);
  const [showCartDetails, setShowCartDetails] = useState(false);
  const orderStartTime = useRef<number>(Date.now());
  // Tracks when each order was accepted (transitioned to "preparing") in this session
  const posPreparingAtMap = useRef<Record<string, number>>({});
  // Clock that ticks every second while Order Status sheet is open, for live countdowns
  const [statusClock, setStatusClock] = useState(Date.now());

  // Drafts
  const [drafts, setDrafts] = useState<DraftOrder[]>([]);
  const [sidebarTab, setSidebarTab] = useState<"running" | "pickups" | "drafts">("running");
  // The website pickup whose payment is being taken (WebsitePickupPaymentDialog); null = closed.
  const [payingPickup, setPayingPickup] = useState<PickupPaymentOrder | null>(null);
  // Opens the slip modal straight on the bill after a pickup payment, instead of its KOT/Bill grid.
  const [slipDirectMode, setSlipDirectMode] = useState<"bill" | undefined>(undefined);

  // Quick Tags
  const [activeTag, setActiveTag] = useState<string | null>(null);

  // Responsive: sidebar & cart panel visibility
  const [showLeftSidebar, setShowLeftSidebar] = useState(false);
  const [mobileView, setMobileView] = useState<"menu" | "cart">("menu");
  const [navOpen, setNavOpen] = useState(false);

  // Order Status
  const [showOrderStatus, setShowOrderStatus] = useState(false);
  const [orderStatusTab, setOrderStatusTab] = useState<"pending" | "preparing" | "ready" | "completed">("pending");
  const [orderStatusTypeFilter, setOrderStatusTypeFilter] = useState<"all" | "Dine In" | "Take Away" | "Delivery" | "Self Order">("all");

  // Tick statusClock every second while Order Status sheet is open
  useEffect(() => {
    if (!showOrderStatus) return;
    const interval = setInterval(() => setStatusClock(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [showOrderStatus]);

  // Low Stock
  const [showLowStock, setShowLowStock] = useState(false);
  const [stockSearch, setStockSearch] = useState("");
  const [stockStatusFilter, setStockStatusFilter] = useState<"all" | "out" | "low">("all");

  // Staff / Waiter
  const [selectedStaff, setSelectedStaff] = useState(user?.name || "Admin User");

  // Future Sale
  const [showFutureSale, setShowFutureSale] = useState(false);
  const [showCreateFutureSale, setShowCreateFutureSale] = useState(false);
  const [futureScheduledDate, setFutureScheduledDate] = useState("");
  const [futureScheduledTime, setFutureScheduledTime] = useState("");
  const [futureNotes, setFutureNotes] = useState("");
  const [futureAdvancePayment, setFutureAdvancePayment] = useState(0);
  const [futureAdvanceMethod, setFutureAdvanceMethod] = useState<string>("Cash");
  const [loadedAdvancePayment, setLoadedAdvancePayment] = useState<number>(0);
  const [loadedAdvanceMethod, setLoadedAdvanceMethod] = useState<string>("");
  const [loadedReservationId, setLoadedReservationId] = useState<string | null>(null);

  // Delivery payment mode (only active when orderType === "Delivery")
  const [deliveryPayMode, setDeliveryPayMode] = useState<"cod" | "advance" | "prepaid">("cod");
  const [advanceEntries, setAdvanceEntries] = useState<PaymentEntry[]>([]);
  const [advanceMethod, setAdvanceMethod] = useState<string>("Cash");
  const [advanceAmount, setAdvanceAmount] = useState<number>(0);

  // Cash Register
  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [showRegisterOpen, setShowRegisterOpen] = useState(true);
  const [showRegisterClose, setShowRegisterClose] = useState(false);
  // Out of POS. A Cashier has no dashboard: "/" sent them straight back here, so they leave to Sales.
  const exitPath = hasPermission("dashboard") ? "/" : "/sales";
  const [openingCashInput, setOpeningCashInput] = useState("");
  const [closingCashInput, setClosingCashInput] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [registerViewTab, setRegisterViewTab] = useState<"counter" | "floor">("counter");
  const [approvingCashId, setApprovingCashId] = useState<string | null>(null);

  const handleApproveCash = async (orderId: string, orderNumber: string) => {
    const targetOrder = (apiOrders as any[]).find(o => o.id === orderId) || (localOrdersData as any[]).find(o => o.id === orderId);
    if (targetOrder?.hasPendingCancellationRequest) {
      toast.error("Cannot approve cash while a cancellation request is pending approval");
      return;
    }
    setApprovingCashId(orderId);
    try {
      markMine();
      const nowIso = new Date().toISOString();
      await orderService.updateOrder(orderId, { cashApproved: true });
      toast.success(`Cash approved for Order ${orderNumber}`);
      setApiOrders(prev => prev.map(o => o.id === orderId ? { ...o, cashApproved: true, updatedAt: nowIso } : o));
      await loadApiOrders();
      const localMatch = localOrdersData.find(o => o.id === orderId);
      if (localMatch) {
        updateDataItem("orders", orderId, { ...localMatch, cashApproved: true, updatedAt: nowIso });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to approve cash");
    } finally {
      setApprovingCashId(null);
    }
  };

  // Order timer
  const [orderElapsed, setOrderElapsed] = useState("00:00:00");

  // Deals — real backend deals (Fixed Bundle/Customizable/%Discount/Buy X Get
  // Y/Order Discount). Order Discount is excluded from the browsing grid: a
  // Promo Code is entered by the customer at self-order/website checkout, not
  // typed in by staff, and a Minimum Spend deal auto-applies with no click
  // needed — createOrder already resolves it server-side on every order.
  const { data: liveDeals = [] } = useQuery({
    queryKey: ["deals", "pos"],
    queryFn: () => dealService.getDeals(),
    staleTime: 60_000,
  });
  const sellableDeals = useMemo(
    () =>
      liveDeals.filter(
        (d) => d.type !== "promo_code" && d.type !== "min_spend" && isDealLive(d).valid && isDealAvailableForChannel(d, orderType)
      ),
    [liveDeals, orderType]
  );

  // Customizable (option_combo): a group-selection dialog, keyed by
  // `${menuItemId}:${variantId ?? ''}` since one option can repeat across
  // groups but never within the same group's own selection set. Also reused
  // for a Buy X Get Y deal that has at least one side in "Customizable" mode
  // (see customizeGroups below) — customizingDealLineId carries the shared
  // redemption id when a Fixed side's items were already added to cart
  // before the dialog opened.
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

  /** A deal card is blocked when its own channel toggle is off for the
   *  current order type — independent of stock. */
  const isDealChannelBlocked = (deal: DealRecord): boolean => !isDealAvailableForChannel(deal, orderType);

  // % Discount: pick which eligible item (and size/qty) the discount applies to.
  const [showDealItemPicker, setShowDealItemPicker] = useState(false);
  const [pickingDeal, setPickingDeal] = useState<DealRecord | null>(null);
  const [pickedDealItemId, setPickedDealItemId] = useState("");
  const [pickedDealVariantId, setPickedDealVariantId] = useState<string | null>(null);
  const [pickedDealQty, setPickedDealQty] = useState(1);

  // Urgent Order
  const [isUrgent, setIsUrgent] = useState(false);

  // Reservation List
  const [showReservations, setShowReservations] = useState(false);
  const [posReservationTab, setPosReservationTab] = useState<"dine_in" | "take_away" | "delivery">("dine_in");

  // Customer History
  const [showCustomerHistory, setShowCustomerHistory] = useState(false);

  // Item Notes
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [tempNotes, setTempNotes] = useState("");

  // Quotation
  const [showQuotation, setShowQuotation] = useState(false);

  // Kitchen Notifications / Display
  const [showKitchenNotifications, setShowKitchenNotifications] = useState(false);
  const [posKitchenTab, setPosKitchenTab] = useState<"all" | "pending" | "preparing" | "ready">("all");

  // Order Modification/Cancellation Dialog
  const [showModifyOrder, setShowModifyOrder] = useState<string | null>(null);
  const [modifyCancelReason, setModifyCancelReason] = useState("");
  const [modifyCancelAction, setModifyCancelAction] = useState<"modify" | "cancel">("modify");
  const [modifyCancelCustomReason, setModifyCancelCustomReason] = useState("");
  const [cancelSelectedItemIds, setCancelSelectedItemIds] = useState<string[]>([]);
  const [cancelApproverId, setCancelApproverId] = useState("");
  const [cancelResponsibleUserId, setCancelResponsibleUserId] = useState("");
  const [cancelPenaltyAmount, setCancelPenaltyAmount] = useState(0);
  const [cancelRefundMethod, setCancelRefundMethod] = useState("cash");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  /** Fixed Bundle and Buy X Get Y prescribe every item the deal contains, so
   *  one click adds the whole redemption — no staff choice needed. Wanting
   *  the offer twice is another click, same as adding any menu item twice. */
  const addDealToCart = (deal: DealRecord) => {
    if (isDealChannelBlocked(deal)) { toast.error(`"${deal.name}" is not available for ${orderType} orders`); return; }
    if (isDealOutOfStock(deal)) { toast.error(`"${deal.name}" is out of stock`); return; }
    if (deal.type === "combo") { addComboDealToCart(deal); return; }
    if (deal.type === "buy_x_get_y") { addBogoDealToCart(deal); return; }
    if (deal.type === "option_combo") { openDealCustomize(deal); return; }
    if (deal.type === "percentage") { openDealItemPicker(deal); return; }
  };

  const addComboDealToCart = (deal: DealRecord) => {
    if (deal.components.length === 0) { toast.error(`"${deal.name}" has no items configured`); return; }
    const rows = deal.components.map((c) => {
      const menuItem: any = foodMenuItems.find((m) => m.id === c.menuItemId);
      const variant = c.variantId ? menuItem?.variants?.find((v: any) => v.id === c.variantId) : undefined;
      return { component: c, menuItem, variant, unitPrice: resolvePrice(variant || menuItem, orderType) };
    });
    if (rows.some((r) => !r.menuItem)) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }

    const grossAmounts = rows.map((r) => r.unitPrice * r.component.qty);
    const savings = Math.max(0, grossAmounts.reduce((s, v) => s + v, 0) - dealChannelPrice(deal, orderType));
    const discounts = allocateDealDiscount(savings, grossAmounts);

    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = rows.map((r, idx) => ({
      id: `${lineId}-${idx}`,
      name: `${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`,
      price: r.unitPrice, qty: r.component.qty, discount: discounts[idx], modifiers: [],
      menuItemId: r.component.menuItemId, variantId: r.component.variantId,
      dealId: deal.id, dealName: deal.name, dealLineId: lineId,
    }));
    setCart((prev) => [...prev, ...newItems]);
    toast.success(`${deal.name} added to cart`);
  };

  /** Each side is independently "Fixed" (added directly, unchanged from
   *  before this feature) or "Customizable" (the customer picks from an
   *  option set — routes into the same dialog Customizable deals use).
   *  A deal with one Fixed side and one Customizable side adds the Fixed
   *  side immediately and opens the dialog only for the Customizable one,
   *  both sharing the same dealLineId so the server sees one redemption. */
  const addBogoDealToCart = (deal: DealRecord) => {
    const buyMode = dealBogoSideMode(deal, "BUY");
    const getMode = dealBogoSideMode(deal, "GET");
    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = [];

    if (buyMode === "fixed") {
      const { buy } = dealBogoSides(deal);
      if (buy.length === 0) { toast.error(`"${deal.name}" is not configured correctly`); return; }
      for (const row of buy) {
        const menuItem: any = foodMenuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        newItems.push({
          id: `${lineId}-buy-${newItems.length}`,
          name: `${menuItem.name}${variant ? ` (${variant.name})` : ""}`,
          price: resolvePrice(variant || menuItem, orderType), qty: row.qty, discount: 0, modifiers: [],
          menuItemId: row.menuItemId, variantId: row.variantId,
          dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealRole: "buy",
        });
      }
    }
    if (getMode === "fixed") {
      const { get } = dealBogoSides(deal);
      if (get.length === 0) { toast.error(`"${deal.name}" is not configured correctly`); return; }
      for (const row of get) {
        const menuItem: any = foodMenuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = resolvePrice(variant || menuItem, orderType);
        const variants = menuItem.variants ?? [];
        const cheapest = variants.length === 0 ? unitPrice : Math.min(...variants.map((v: any) => resolvePrice(v, orderType)));
        const cappedUnitPrice = capFreeUnitPrice(row.variantId, unitPrice, cheapest);
        const coveragePercent = dealChannelPercent(deal, orderType, 100);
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
      if (newItems.length > 0) setCart((prev) => [...prev, ...newItems]);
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
    setCart((prev) => [...prev, ...newItems]);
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
        const menuItem: any = foodMenuItems.find((m) => m.id === option.menuItemId);
        if (!menuItem) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }
        const variant = option.variantId ? menuItem.variants?.find((v: any) => v.id === option.variantId) : undefined;
        const unitPrice = resolvePrice(variant || menuItem, orderType) + (option.extraPrice || 0);
        if (bogoSide === "GET") {
          const coveragePercent = dealChannelPercent(deal, orderType, 100);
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
      setCart((prev) => [...prev, ...newItems]);
      setShowDealCustomize(false);
      setCustomizingDeal(null);
      setCustomizingDealLineId(null);
      toast.success(`${deal.name} added to cart`);
      return;
    }

    const rows = picks.map(({ groupId, option }) => {
      const menuItem: any = foodMenuItems.find((m) => m.id === option.menuItemId);
      const variant = option.variantId ? menuItem?.variants?.find((v: any) => v.id === option.variantId) : undefined;
      return { groupId, option, menuItem, variant, unitPrice: resolvePrice(variant || menuItem, orderType) + (option.extraPrice || 0) };
    });
    if (rows.some((r) => !r.menuItem)) { toast.error(`A menu item in "${deal.name}" is no longer available`); return; }

    const grossAmounts = rows.map((r) => r.unitPrice);
    const savings = Math.max(0, grossAmounts.reduce((s, v) => s + v, 0) - dealChannelPrice(deal, orderType));
    const discounts = allocateDealDiscount(savings, grossAmounts);

    const lineId = `deal-${deal.id}-${Date.now()}`;
    const newItems: CartItem[] = rows.map((r, idx) => ({
      id: `${lineId}-${idx}`,
      name: `${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`,
      price: r.unitPrice, qty: 1, discount: discounts[idx], modifiers: [],
      menuItemId: r.option.menuItemId, variantId: r.option.variantId,
      dealId: deal.id, dealName: deal.name, dealLineId: lineId, dealGroupId: r.groupId,
    }));
    setCart((prev) => [...prev, ...newItems]);
    setShowDealCustomize(false);
    setCustomizingDeal(null);
    toast.success(`${deal.name} added to cart`);
  };

  const eligibleDealItems = useMemo(() => {
    if (!pickingDeal) return [];
    return foodMenuItems.filter((m: any) =>
      pickingDeal.applicableItems.includes(m.id) ||
      (m.categoryId && pickingDeal.applicableCategories.includes(m.categoryId))
    );
  }, [pickingDeal, foodMenuItems]);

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
    const menuItem: any = foodMenuItems.find((m) => m.id === pickedDealItemId);
    if (!menuItem) return;
    const variant = pickedDealVariantId ? menuItem.variants?.find((v: any) => v.id === pickedDealVariantId) : undefined;
    if ((menuItem.variants?.length ?? 0) > 0 && !variant) { toast.error("Pick a size"); return; }

    const unitPrice = resolvePrice(variant || menuItem, orderType);
    const percent = dealChannelPercent(deal, orderType, deal.discountPercent ?? 0);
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
    setCart((prev) => [...prev, newItem]);
    setShowDealItemPicker(false);
    setPickingDeal(null);
    toast.success(`${deal.name} added to cart`);
  };

  /** Same "genuinely 0 units makeable right now" check addToCart/confirmAddToCart
   *  already run for a plain menu item, reused here so a deal can't be added
   *  when a menu item it needs is out of stock. */
  const isMenuItemOutOfStock = (menuItemId: string, variantId: string | null): boolean => {
    const menuItem: any = foodMenuItems.find((m) => m.id === menuItemId);
    if (!menuItem) return true;
    const avail = calculateFoodAvailability(menuItem.recipes || [], variantId, ingredientStockMap, productionStockMap);
    return avail.isRestricted && avail.availableQuantity === 0;
  };

  /** Whether a deal can be redeemed at all right now, given live stock:
   *  - Fixed Bundle: every listed component must be makeable.
   *  - Customizable: every choice step must have at least one option left.
   *  - % Discount: at least one eligible item/variant must still be in stock
   *    (it discounts whatever's ordered, so it's blocked only when nothing
   *    it could apply to is available).
   *  - Buy X Get Y: every "buy" row and every "get" row must be makeable —
   *    it adds the whole redemption in one click, so a partial add isn't an
   *    option the way it is for a plain multi-size item. */
  const isDealOutOfStock = (deal: DealRecord): boolean => {
    if (deal.type === "combo") {
      return deal.components.some((c) => isMenuItemOutOfStock(c.menuItemId, c.variantId));
    }
    if (deal.type === "option_combo") {
      return deal.optionGroups.some((g) => g.options.every((o) => isMenuItemOutOfStock(o.menuItemId, o.variantId)));
    }
    if (deal.type === "percentage") {
      const eligible = foodMenuItems.filter((m: any) =>
        deal.applicableItems.includes(m.id) || (m.categoryId && deal.applicableCategories.includes(m.categoryId))
      );
      if (eligible.length === 0) return false;
      return eligible.every((m: any) => {
        const variants = m.variants || [];
        return variants.length === 0
          ? isMenuItemOutOfStock(m.id, null)
          : variants.every((v: any) => isMenuItemOutOfStock(m.id, v.id));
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
      // A Customizable group is out of stock only once every option in it is —
      // same "step availability" rule option_combo already uses.
      return groups.some((g) => g.options.every((o) => isMenuItemOutOfStock(o.menuItemId, o.variantId)));
    };
    return sideOutOfStock("BUY") || sideOutOfStock("GET");
  };

  /** Everything the rich POS deal card needs — the same "included items +
   *  crossed-out regular price + deal price + SAVE%" shape as DealForm's Live
   *  POS Card Preview, computed against the live menu at the current order
   *  type instead of the form's in-progress draft state. */
  const dealCardPricing = (deal: DealRecord): {
    lines: string[];
    priceLabel: string;
    regularLabel: string | null;
    regularStrike: boolean;
    savingsPercent: number;
  } => {
    if (deal.type === "combo") {
      const rows = deal.components.map((c) => {
        const menuItem: any = foodMenuItems.find((m) => m.id === c.menuItemId);
        const variant = c.variantId ? menuItem?.variants?.find((v: any) => v.id === c.variantId) : undefined;
        return { c, menuItem, variant };
      });
      const lines = rows.filter((r) => r.menuItem).map((r) => `${r.c.qty}x ${r.menuItem.name}${r.variant ? ` (${r.variant.name})` : ""}`);
      const regular = rows.reduce((s, r) => (r.menuItem ? s + resolvePrice(r.variant || r.menuItem, orderType) * r.c.qty : s), 0);
      const dealPrice = dealChannelPrice(deal, orderType);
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
      let minRegular = 0;
      deal.optionGroups.forEach((g) => {
        const prices = g.options
          .map((o) => {
            const menuItem: any = foodMenuItems.find((m) => m.id === o.menuItemId);
            if (!menuItem) return null;
            const variant = o.variantId ? menuItem.variants?.find((v: any) => v.id === o.variantId) : undefined;
            return resolvePrice(variant || menuItem, orderType) + (o.extraPrice || 0);
          })
          .filter((p): p is number => p != null)
          .sort((a, b) => a - b);
        if (prices.length > 0) {
          const pick = Math.min(g.maxSelections || 1, prices.length);
          minRegular += prices.slice(0, pick).reduce((s, p) => s + p, 0);
        }
      });
      const dealPrice = dealChannelPrice(deal, orderType);
      const savingsPercent = minRegular > dealPrice ? Math.round(((minRegular - dealPrice) / minRegular) * 100) : 0;
      return {
        lines: deal.optionGroups.map((g) => g.label),
        priceLabel: `Rs. ${dealPrice.toLocaleString()}`,
        regularLabel: minRegular > dealPrice ? `Rs. ${minRegular.toLocaleString()}` : null,
        regularStrike: true,
        savingsPercent,
      };
    }
    if (deal.type === "percentage") {
      const items = foodMenuItems.filter((m: any) =>
        deal.applicableItems.includes(m.id) || (m.categoryId && deal.applicableCategories.includes(m.categoryId))
      );
      const lines = items.map((m: any) => m.name);
      const percent = dealChannelPercent(deal, orderType, deal.discountPercent ?? 0);
      const prices: number[] = [];
      items.forEach((m: any) => {
        if (m.variants?.length) m.variants.forEach((v: any) => prices.push(resolvePrice(v, orderType)));
        else prices.push(resolvePrice(m, orderType));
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
    // buy_x_get_y — a Fixed side lists its exact required rows; a
    // Customizable side lists its group labels and prices the cheapest
    // option in each (a preview only — the server prices the customer's
    // actual pick once they choose).
    const lines: string[] = [];
    let buyTotal = 0, getTotal = 0, freeTotal = 0;

    if (dealBogoSideMode(deal, "BUY") === "fixed") {
      dealBogoSides(deal).buy.forEach((row) => {
        const menuItem: any = foodMenuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) return;
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = resolvePrice(variant || menuItem, orderType);
        buyTotal += unitPrice * row.qty;
        lines.push(`Buy ${row.qty}x ${menuItem.name}${variant ? ` (${variant.name})` : ""}`);
      });
    } else {
      dealBogoOptionGroups(deal, "BUY").forEach((g) => {
        const prices = g.options
          .map((o) => {
            const menuItem: any = foodMenuItems.find((m) => m.id === o.menuItemId);
            if (!menuItem) return null;
            const variant = o.variantId ? menuItem.variants?.find((v: any) => v.id === o.variantId) : undefined;
            return resolvePrice(variant || menuItem, orderType) + (o.extraPrice || 0);
          })
          .filter((p): p is number => p != null);
        if (prices.length === 0) return;
        buyTotal += Math.min(...prices);
        lines.push(`Buy: ${g.label}`);
      });
    }

    if (dealBogoSideMode(deal, "GET") === "fixed") {
      dealBogoSides(deal).get.forEach((row) => {
        const menuItem: any = foodMenuItems.find((m) => m.id === row.menuItemId);
        if (!menuItem) return;
        const variant = row.variantId ? menuItem.variants?.find((v: any) => v.id === row.variantId) : undefined;
        const unitPrice = resolvePrice(variant || menuItem, orderType);
        const variants = menuItem.variants ?? [];
        const cheapest = variants.length === 0 ? unitPrice : Math.min(...variants.map((v: any) => resolvePrice(v, orderType)));
        const cappedUnitPrice = capFreeUnitPrice(row.variantId, unitPrice, cheapest);
        const coveragePercent = dealChannelPercent(deal, orderType, 100);
        const freeUnitPrice = Math.round(cappedUnitPrice * (coveragePercent / 100) * 100) / 100;
        getTotal += unitPrice * row.qty;
        freeTotal += freeUnitPrice * row.qty;
        lines.push(`Get ${row.qty}x ${menuItem.name}${variant ? ` (${variant.name})` : ""}${freeUnitPrice <= 0 ? "" : freeUnitPrice >= unitPrice ? " (Free)" : " (Discounted)"}`);
      });
    } else {
      const coveragePercent = dealChannelPercent(deal, orderType, 100);
      dealBogoOptionGroups(deal, "GET").forEach((g) => {
        const prices = g.options
          .map((o) => {
            const menuItem: any = foodMenuItems.find((m) => m.id === o.menuItemId);
            if (!menuItem) return null;
            const variant = o.variantId ? menuItem.variants?.find((v: any) => v.id === o.variantId) : undefined;
            return resolvePrice(variant || menuItem, orderType) + (o.extraPrice || 0);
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

  const isPosOrder = useCallback((o: any) => {
    if (!o) return false;
    const src = (o.orderSource || "").toLowerCase().trim();
    if (src === "waiter" || src === "self-order" || src === "website" || src === "online" || src === "qr") {
      return false;
    }
    const typeStr = (o.type || "").toLowerCase().trim();
    if (typeStr === "self order" || typeStr === "self-order" || typeStr === "online") {
      return false;
    }
    const staff = (o.staff || o.staffName || "").toLowerCase().trim();
    if (staff.includes("waiter") || staff.includes("self order") || staff.includes("online")) {
      return false;
    }
    const staffRole = (o.staffRole || o.staff?.role || "").toLowerCase().trim();
    if (staffRole.includes("waiter")) {
      return false;
    }
    return true;
  }, []);

  const runningOrders = useMemo(() => {
    return allOrdersData.filter((o) => (o.status === "preparing" || o.status === "pending") && isPosOrder(o));
  }, [allOrdersData, isPosOrder]);

  // Website pickups waiting to be paid at this counter (accepted, open, unpaid), newest first.
  const pickupOrders = useMemo(
    () => allOrdersData
      .filter((o) => isCollectablePickup(o))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
    [allOrdersData]
  );
  const pickupPaymentMethods: string[] = effectiveSettings?.paymentMethods?.length
    ? effectiveSettings.paymentMethods
    : ["Cash"];

  // Load tables from backend
  const loadTables = useCallback(() => {
    tableService.getTables().then(setBackendTables).catch(() => {});
  }, []);

  useEffect(() => {
    loadTables();
  }, [loadTables]);

  // Real-time push, plus a 60s visibility-gated safety poll (matches orders/reservations above).
  useTableEvents(loadTables);
  useVisiblePolling(loadTables, 180_000);

  // Load available riders when delivery type is selected
  useEffect(() => {
    if (orderType === "Delivery") {
      deliveryService.getRiders()
        .then(riders => setApiRiders(riders.filter(r => r.status !== "offline" && (r.activeDeliveries || 0) < 5)))
        .catch(() => {});
    }
  }, [orderType]);

  // Check for open shift on mount via API
  useEffect(() => {
    shiftService.getActiveShift()
      .then(shift => {
        if (shift) {
          setActiveShift(shift);
          setShowRegisterOpen(false);
        }
      })
      .catch(() => { /* no active shift or network error — show open dialog */ })
      .finally(() => setShiftLoading(false));
  }, []);

  const shiftSales = useMemo(() => {
    const configuredMethods: string[] = (effectiveSettings as any)?.paymentMethods ?? ["Cash", "Credit Card", "Account", "JazzCash", "EasyPaisa"];

    const createMethodMap = () => {
      const map: Record<string, number> = {};
      configuredMethods.forEach((m) => { map[m] = 0; });
      return map;
    };

    if (!activeShift) return {
      total: 0, cash: 0, card: 0, online: 0, nonCash: 0, count: 0,
      byMethod: createMethodMap(),
      pos: { total: 0, cash: 0, card: 0, online: 0, nonCash: 0, count: 0, byMethod: createMethodMap() },
      waiter: { total: 0, cash: 0, card: 0, online: 0, nonCash: 0, count: 0, byMethod: createMethodMap(), orders: [] as any[], pendingOrders: [] as any[], pendingTotal: 0, pendingCount: 0 }
    };

    const shiftStartMs = new Date(activeShift.openedAt).getTime();
    const isWaiterOrder = (o: any) => {
      if (!o) return false;
      const src = (o.orderSource || "").toLowerCase();
      if (src === "pos") return false;
      if (src === "waiter" || src === "self-order" || src === "table") return true;
      const staffRole = (o.staffRole || o.staff?.role || "").toLowerCase();
      if (staffRole.includes("waiter")) return true;
      const staff = (o.staff || "").toLowerCase();
      if (staff.includes("waiter")) return true;
      return false;
    };
    const isCashOrder = (o: any) => {
      const pm = (o.paymentMethod || "").toLowerCase().trim();
      return pm.includes("cash") && !pm.includes("jazz") && !pm.includes("easy") && !pm.includes("online") && !pm.includes("card") && !pm.includes("mobile") && !pm.includes("paisa");
    };

    const getSafeOrderTimestamp = (o: any): number => {
      if (!o) return 0;
      let maxMs = 0;
      if (o.createdAt) {
        const ms = new Date(o.createdAt).getTime();
        if (!isNaN(ms) && ms > maxMs) maxMs = ms;
      }
      if (o.updatedAt) {
        const ms = new Date(o.updatedAt).getTime();
        if (!isNaN(ms) && ms > maxMs) maxMs = ms;
      }
      if (maxMs > 0) return maxMs;

      if (o.date) {
        const dateStr = String(o.date).split("T")[0];
        const timeStr = o.time ? String(o.time).trim() : "";
        if (timeStr) {
          const ms = new Date(`${dateStr} ${timeStr}`).getTime();
          if (!isNaN(ms) && ms > 0) return ms;
        }
        const ms = new Date(dateStr).getTime();
        if (!isNaN(ms) && ms > 0) return ms;
      }
      return 0;
    };

    const shiftOrders = allOrdersData.filter(o => {
      if (o.status === "cancelled") return false;
      const orderTimeMs = getSafeOrderTimestamp(o);
      return orderTimeMs >= shiftStartMs;
    });

    const parsePaymentSplits = (paymentMethodStr: string, orderTotal: number) => {
      const pm = (paymentMethodStr || "Cash").trim();
      const splits: { method: string; amount: number }[] = [];

      if (pm.includes(":") && (pm.includes(",") || pm.includes("Rs") || /\d+/.test(pm))) {
        const parts = pm.split(",");
        parts.forEach((part) => {
          const subParts = part.split(":");
          if (subParts.length >= 2) {
            const rawMethod = subParts[0].trim();
            // Remove currency symbols (e.g. "Rs." or "Rs") before matching number
            const cleanedValStr = subParts[1].replace(/Rs\.?/gi, "").trim();
            const numMatch = cleanedValStr.match(/\d+(?:\.\d+)?/);
            if (numMatch) {
              const val = parseFloat(numMatch[0]);
              if (!isNaN(val) && val > 0) {
                splits.push({ method: rawMethod, amount: val });
              }
            }
          }
        });
      }

      if (splits.length > 0) {
        const rawSum = splits.reduce((sum, s) => sum + s.amount, 0);
        if (rawSum > 0 && Math.abs(rawSum - orderTotal) > 0.01) {
          const ratio = orderTotal / rawSum;
          splits.forEach(s => {
            s.amount = Math.round(s.amount * ratio * 100) / 100;
          });
        }
      } else {
        splits.push({ method: pm, amount: orderTotal });
      }

      return splits;
    };

    const processGroup = (ordersList: any[]) => {
      let total = 0;
      let cash = 0;
      let card = 0;
      let online = 0;
      const byMethod = createMethodMap();

      ordersList.forEach(o => {
        const pm = o.paymentMethod || '';
        const hasAdvancePM = /advance\s*\(/i.test(pm);
        const hasCODBalancePM = /cod balance\s*\(/i.test(pm);

        // For advance delivery orders, only count what the cashier actually collected at the POS counter.
        // The remaining COD balance is the rider's responsibility, not the POS register's.
        let orderAmt = Number(o.total || 0);
        let splitPm = pm;
        // A booking's tracked advance is on whoever took it (Cash Hub "Reservation Advance"), never in
        // this drawer — same rule as the backend's classifyOrderCash.
        const advancePaid = Number(o.advancePayment || 0);
        const trackedAdvance = o.reservationId && advancePaid > 0 ? Math.min(advancePaid, orderAmt) : 0;
        const netParts = parseNetParts(pm);
        if (hasAdvancePM && netParts.length > 0) {
          // Advance paid earlier, the rest at this counter ("Advance (Cash): Rs.500, Net (JazzCash): Rs.1008").
          // This used to count only the advance.
          const parts = trackedAdvance > 0 ? netParts : [{ method: advanceMethodOf(pm), amount: advancePaid }, ...netParts];
          orderAmt = splitTotal(parts);
          splitPm = buildPaymentMethodString(parts);
        } else if (hasAdvancePM) {
          if (advancePaid > 0) {
            orderAmt = advancePaid - trackedAdvance;
          } else {
            // Fallback: parse advance amount directly from PM string
            // e.g. "Advance (JazzCash): Rs.485" → 485
            const amtMatch = pm.match(/Rs\.?\s*(\d+(?:\.\d+)?)/i);
            if (amtMatch) orderAmt = parseFloat(amtMatch[1]);
          }
        } else if (o.riderId) {
          // Pure COD delivery (no cashier-collected advance) — the rider collects
          // 100% on delivery, so none of it ever lands in this cashier's drawer.
          // It's tracked under the rider's own balance in Cash Hub instead.
          orderAmt = 0;
        } else {
          orderAmt -= trackedAdvance;
        }
        total += orderAmt;

        const splits = parsePaymentSplits(splitPm, orderAmt);

        splits.forEach(({ method, amount }) => {
          const mLower = method.toLowerCase();

          const isCash = mLower.includes("cash") && !mLower.includes("jazz") && !mLower.includes("easy") && !mLower.includes("online") && !mLower.includes("card") && !mLower.includes("mobile") && !mLower.includes("paisa");

          if (isCash) {
            cash += amount;
          } else if (mLower.includes("card") || mLower.includes("bank")) {
            card += amount;
          } else {
            online += amount;
          }

          let matched = false;
          // 1. Try exact match first
          for (const m of configuredMethods) {
            if (m.toLowerCase() === mLower) {
              byMethod[m] = (byMethod[m] || 0) + amount;
              matched = true;
              break;
            }
          }
          // 2. Try partial match if exact match not found
          if (!matched) {
            for (const m of configuredMethods) {
              const confLower = m.toLowerCase();
              if (confLower === "cash" && !isCash) continue;
              if (mLower.includes(confLower) || confLower.includes(mLower)) {
                byMethod[m] = (byMethod[m] || 0) + amount;
                matched = true;
                break;
              }
            }
          }
          if (!matched) {
            byMethod[method] = (byMethod[method] || 0) + amount;
          }
        });
      });

      return { total, cash, card, online, nonCash: Math.max(0, total - cash), count: ordersList.length, byMethod };
    };

    const isSettledOrder = (o: any) => {
      const status = (o.status || "").toLowerCase();
      const method = (o.paymentMethod || "").toLowerCase().trim();
      if (status === "completed") return true;
      if (method === "cash on delivery" || method === "cod" || method === "cash-on-delivery") {
        return Number(o.advancePayment || 0) > 0;
      }
      if (method && method !== "pending" && method !== "unpaid") return true;
      return false;
    };

    const isApprovedOrder = (o: any) => {
      if (!isWaiterOrder(o)) return true;
      if (o.cashApproved === true) return true;
      const pm = (o.paymentMethod || "").toLowerCase().trim();
      const isCash = pm.includes("cash") && !pm.includes("jazz") && !pm.includes("easy") && !pm.includes("online") && !pm.includes("card") && !pm.includes("mobile") && !pm.includes("paisa");
      if (!isCash) return true;
      return false;
    };

    const allWaiterOrders = shiftOrders.filter(isWaiterOrder);
    const waiterOrders = allWaiterOrders.filter(isSettledOrder);
    const approvedWaiterOrders = waiterOrders.filter(isApprovedOrder);
    const pendingWaiterOrders = allWaiterOrders.filter(o => !isSettledOrder(o));

    const posOrders = shiftOrders.filter(o => !isWaiterOrder(o) && isSettledOrder(o));
    const settledShiftOrders = shiftOrders.filter(isSettledOrder).filter(isApprovedOrder);

    const posGroup = processGroup(posOrders);
    const waiterGroup = processGroup(approvedWaiterOrders);
    const overallGroup = processGroup(settledShiftOrders);

    return {
      total: overallGroup.total,
      cash: overallGroup.cash,
      card: overallGroup.card,
      online: overallGroup.online,
      nonCash: overallGroup.nonCash,
      count: overallGroup.count,
      byMethod: overallGroup.byMethod,
      pos: posGroup,
      waiter: {
        ...waiterGroup,
        orders: waiterOrders,
        pendingOrders: pendingWaiterOrders,
        pendingTotal: pendingWaiterOrders.reduce((s, o) => s + Number(o.total || 0), 0),
        pendingCount: pendingWaiterOrders.length,
      }
    };
  }, [allOrdersData, activeShift, effectiveSettings]);

  const todayDateStr = useMemo(() => new Date().toISOString().split("T")[0], []);

  const activeOrders = useMemo(() => allOrdersData.filter(o => o.status !== "cancelled" && o.status !== "scheduled"), [allOrdersData]);
  const activeOrdersCount = activeOrders.filter(o => o.status !== "completed").length;
  const ordersByStatus = useMemo(() => ({
    pending: activeOrders.filter(o => o.status === "pending"),
    preparing: activeOrders.filter(o => o.status === "preparing"),
    ready: activeOrders.filter(o => o.status === "ready"),
    completed: activeOrders.filter(o => o.status === "completed" && (o.date ? o.date.startsWith(todayDateStr) : true)).sort((a, b) => new Date(b.date || Date.now()).getTime() - new Date(a.date || Date.now()).getTime()),
  }), [activeOrders, todayDateStr]);

  const futureOrders = useMemo(() =>
    allOrdersData.filter(o => o.isFutureSale === true && o.status === "scheduled")
      .sort((a, b) => {
        const dateA = a.scheduledDate || a.date;
        const dateB = b.scheduledDate || b.date;
        return dateA.localeCompare(dateB);
      }),
    [allOrdersData]
  );

  const lowStockItems = useMemo(() => {
    if (apiLowStockItems.length > 0) {
      return apiLowStockItems.map(i => ({
        ...i,
        category: i.category?.name || '',
        unit: i.unit?.name || '',
      }));
    }
    return ingredients.filter((i: any) => i.status === "active" && i.currentStock <= i.lowStockLevel);
  }, [apiLowStockItems, ingredients]);

  // Fetch the kitchen warehouse for this outlet to get per-warehouse ingredient stock
  // (same stock the backend order validator checks — must match to avoid false availability signals)
  const { data: kitchenWarehouses = [] } = useQuery({
    queryKey: ["kitchen-warehouses", user?.outletId],
    queryFn: () => warehouseService.getAll({ type: 'KITCHEN', outletId: user?.outletId ?? undefined }),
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
      // Use kitchen warehouse-level stock (same as backend order validation)
      for (const ws of kitchenWarehouseStock) {
        if (ws?.ingredient?.id) map.set(ws.ingredient.id, Number(ws.currentStock ?? 0));
      }
    } else {
      // Fallback to global ingredient stock if no kitchen warehouse exists
      const list = ingredients || [];
      for (const ing of list || []) {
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
    for (const item of apiProductionStock || []) {
      if (item?.productionItemId) {
        const existing = map.get(item.productionItemId) || 0;
        map.set(item.productionItemId, existing + Number(item.currentStock ?? 0));
      }
    }
    return map;
  }, [apiProductionStock]);

  const lowStockFoodItems = useMemo(() => {
    const list: {
      id: string;
      foodName: string;
      sizeName?: string;
      variantId?: string | null;
      availableQuantity: number;
      status: 'low' | 'out_of_stock';
      limitingIngredient?: string;
    }[] = [];

    for (const item of foodMenuItems) {
      const recipes: RecipeIngredient[] = (item as any).recipes || [];
      if (recipes.length === 0) continue;

      // Each dish decides its own warning point (Food Menu form). `??` not
      // `||`, because 0 means "only tell me when it's actually out" and must
      // not fall through to the default of 5.
      const lowStockAlert = (item as any).lowStockAlert ?? DEFAULT_LOW_STOCK_ALERT;
      const variants = (item as any).variants || [];
      if (variants.length > 0) {
        for (const v of variants) {
          const avail = calculateFoodAvailability(recipes, v.id, ingredientStockMap, productionStockMap, lowStockAlert);
          if (avail.isRestricted && (avail.status === 'low' || avail.status === 'out_of_stock')) {
            list.push({
              id: `${item.id}-${v.id}`,
              foodName: item.name,
              sizeName: v.name,
              variantId: v.id,
              availableQuantity: avail.availableQuantity,
              status: avail.status,
              limitingIngredient: avail.limitingIngredient,
            });
          }
        }
      } else {
        const avail = calculateFoodAvailability(recipes, null, ingredientStockMap, productionStockMap, lowStockAlert);
        if (avail.isRestricted && (avail.status === 'low' || avail.status === 'out_of_stock')) {
          list.push({
            id: item.id,
            foodName: item.name,
            availableQuantity: avail.availableQuantity,
            status: avail.status,
            limitingIngredient: avail.limitingIngredient,
          });
        }
      }
    }
    return list;
  }, [foodMenuItems, ingredientStockMap, productionStockMap]);

  /** Depleted PRODUCTION items (Pizza Dough, Burger Dough…), shaped like an
   *  ingredient row so the Ingredients tab can render them unchanged.
   *
   *  Why this exists: stock lives in three layers, and the Ingredients tab only
   *  ever read layer 1 (`Ingredient`). A dish whose recipe depends on a
   *  production item would show on the Food Items tab as
   *  "Depleted: Pizza Dough" while the Ingredients tab sat empty and the two
   *  tabs flatly contradicted each other — Pizza Dough is a ProductionItem, so
   *  no `Ingredient` row for it exists to find.
   *
   *  Built from BOTH the live production-stock rows AND the production items
   *  referenced by recipes, because an item that has never been produced (or
   *  whose stock row was cleaned up) has no row at all yet still reads as 0 and
   *  still blocks its dishes.
   *
   *  Only "out of stock" is reported: neither ProductionItem nor
   *  ProductionWarehouseStock carries a lowStockLevel, so there is no threshold
   *  to judge "running low" against. Adding one is a separate change. */
  const outOfStockProductionItems = useMemo(() => {
    const meta = new Map<string, { name: string; unit: string }>();

    for (const row of apiProductionStock) {
      if (row?.item?.id) meta.set(row.item.id, { name: row.item.name, unit: row.item.unit });
    }
    for (const item of foodMenuItems) {
      for (const r of (((item as any).recipes || []) as RecipeIngredient[])) {
        const pid = (r as any).productionItemId;
        if (pid && !meta.has(pid)) {
          meta.set(pid, { name: (r as any).productionItem?.name || 'Production Item', unit: (r as any).productionItem?.unit || '' });
        }
      }
    }

    const out: any[] = [];
    meta.forEach((info, pid) => {
      const stock = productionStockMap.get(pid) ?? 0;
      if (stock > 0) return;
      out.push({
        id: `production:${pid}`,
        name: info.name,
        category: 'Production',
        unit: info.unit,
        currentStock: stock,
        lowStockLevel: 0,
      });
    });
    return out;
  }, [apiProductionStock, foodMenuItems, productionStockMap]);

  /** What the Ingredients tab actually lists: raw ingredients plus any depleted
   *  production item, so it can never again disagree with the Food Items tab. */
  const ingredientAlerts = useMemo(
    () => [...lowStockItems, ...outOfStockProductionItems],
    [lowStockItems, outOfStockProductionItems]
  );

  const foodOutOfStockCount = useMemo(() => lowStockFoodItems.filter(i => i.status === 'out_of_stock').length, [lowStockFoodItems]);
  const foodLowStockCount = useMemo(() => lowStockFoodItems.filter(i => i.status === 'low').length, [lowStockFoodItems]);

  const ingOutOfStockCount = useMemo(() => ingredientAlerts.filter((i: any) => Number(i.currentStock || 0) <= 0).length, [ingredientAlerts]);
  const ingLowStockCount = useMemo(() => ingredientAlerts.filter((i: any) => Number(i.currentStock || 0) > 0).length, [ingredientAlerts]);

  const filteredLowStockFoodItems = useMemo(() => {
    return lowStockFoodItems.filter(item => {
      const q = stockSearch.trim().toLowerCase();
      const matchesSearch = !q ||
        item.foodName.toLowerCase().includes(q) ||
        (item.sizeName && item.sizeName.toLowerCase().includes(q)) ||
        (item.limitingIngredient && item.limitingIngredient.toLowerCase().includes(q));

      if (!matchesSearch) return false;
      if (stockStatusFilter === "out") return item.status === "out_of_stock";
      if (stockStatusFilter === "low") return item.status === "low";
      return true;
    });
  }, [lowStockFoodItems, stockSearch, stockStatusFilter]);

  const filteredLowStockIngredients = useMemo(() => {
    return ingredientAlerts.filter((item: any) => {
      const q = stockSearch.trim().toLowerCase();
      const matchesSearch = !q ||
        item.name.toLowerCase().includes(q) ||
        (item.category && item.category.toLowerCase().includes(q));

      if (!matchesSearch) return false;
      const isOutOfStock = Number(item.currentStock || 0) <= 0;
      if (stockStatusFilter === "out") return isOutOfStock;
      if (stockStatusFilter === "low") return !isOutOfStock;
      return true;
    });
  }, [ingredientAlerts, stockSearch, stockStatusFilter]);

  const activeStaff = useMemo(() => {
    if (!apiStaff || apiStaff.length === 0) return [];
    const waitersOnly = apiStaff.filter((s: any) => !s.role || s.role.toLowerCase() === "waiter");
    return waitersOnly.length > 0 ? waitersOnly : apiStaff;
  }, [apiStaff]);

  // Today's reservations for POS view (from API)
  const todayStr = new Date().toISOString().split("T")[0];

  const getEffectiveStatus = useCallback((r: { date: string; time: string; status: string; orderId?: string | null }) => {
    if (r.status === "completed") return "completed";
    if (r.orderId && allOrdersData.some(o => o.id === r.orderId && o.status === "completed")) return "completed";
    if (r.status === "seated" || r.orderId) return "seated";
    if (r.status === "cancelled" || r.status === "noShow") return r.status;
    const now = new Date();
    const todayStrVal = now.toISOString().split("T")[0];
    const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    if (r.date < todayStrVal || (r.date === todayStrVal && currentHHMM >= r.time)) {
      return "not_arrived";
    }
    return r.status;
  }, [allOrdersData]);

  const todayReservations = useMemo(() =>
    apiReservations
      .filter(r => {
        if (r.date !== todayStr) return false;
        if (r.status === "pending" || r.status === "cancelled" || r.status === "noShow" || r.status === "completed") return false;
        if (getEffectiveStatus(r) === "completed") return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
    [apiReservations, todayStr, getEffectiveStatus]
  );

  // Kitchen Notifications — orders marked "ready" by kitchen
  const kitchenNotifications = useMemo(() =>
    allOrdersData
      .filter(o => o.status === "ready")
      .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time)),
    [allOrdersData]
  );

  // Product availability counts
  const productAvailability = useMemo(() => {
    const available = foodMenuItems.filter(i => i.available);
    const unavailable = foodMenuItems.filter(i => !i.available);
    return { available: available.length, unavailable: unavailable.length, total: foodMenuItems.length };
  }, [foodMenuItems]);

  // Prefer API customers; fall back to localStorage
  const effectiveCustomers = apiCustomers.length > 0 ? apiCustomers : customersList;

  // Customer history
  const customerHistory = useMemo(() => {
    if (!selectedCustomer) return null;
    const cust = effectiveCustomers.find((c: any) => c.id === selectedCustomer);
    if (!cust) return null;
    const custOrders = allOrdersData.filter(o => orderBelongsToCustomer(o as any, cust));
    const avgBill = custOrders.length > 0 ? Math.round(custOrders.reduce((s, o) => s + o.total, 0) / custOrders.length) : 0;
    const lastVisit = custOrders.length > 0 ? custOrders.sort((a, b) => b.date.localeCompare(a.date))[0]?.date : "-";
    const topItems: Record<string, number> = {};
    custOrders.forEach(o => o.items.forEach(i => { topItems[i.name] = (topItems[i.name] || 0) + i.qty; }));
    const topItemsSorted = Object.entries(topItems).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { ...cust, orderCount: custOrders.length, avgBill, lastVisit, topItems: topItemsSorted, recentOrders: custOrders.slice(0, 5) };
  }, [selectedCustomer, customersList, allOrdersData]);

  // Timer for finalize sale
  useEffect(() => {
    if (!showFinalizeSale) return;
    const start = orderStartTime.current;
    const interval = setInterval(() => {
      const diff = Math.floor((Date.now() - start) / 1000);
      const h = String(Math.floor(diff / 3600)).padStart(2, "0");
      const m = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
      const s = String(diff % 60).padStart(2, "0");
      setOrderElapsed(`${h}:${m}:${s}`);
    }, 1000);
    return () => clearInterval(interval);
  }, [showFinalizeSale]);

  // Sync cart to localStorage for Customer Display
  useEffect(() => {
    const customerDisplayData = {
      cart: cart.map(item => ({ name: item.name, qty: item.qty, price: item.price, discount: item.discount, modifiers: item.modifiers })),
      orderType,
      tableNumber,
      customerName: selectedCustomer ? effectiveCustomers.find(c => c.id === selectedCustomer)?.name || "Walk-in" : "Walk-in",
      subtotal: itemsSubtotal,
      orderDiscount,
      tax,
      total,
      status: cart.length > 0 ? "active" as const : "idle" as const,
      timestamp: Date.now(),
    };
    localStorage.setItem("ovenisto-pos-cart", JSON.stringify(customerDisplayData));
  }, [cart, orderType, tableNumber, selectedCustomer, orderDiscount]);

  const handleCancelOrder = useCallback(async (order: any) => {
    const finalReason = modifyCancelReason === "Other" ? modifyCancelCustomReason.trim() : modifyCancelReason;
    if (!finalReason) { toast.error("Reason is required"); return; }
    if (!cancelApproverId) { toast.error("Select an approver"); return; }

    const activeItems = order.items.filter((i: any) => i.status !== "cancelled");
    const isFullCancel = cancelSelectedItemIds.length === 0 || cancelSelectedItemIds.length === activeItems.length;

    const refundAmount = isFullCancel
      ? order.total
      : activeItems.filter((i: any) => cancelSelectedItemIds.includes(i.id))
          .reduce((s: number, i: any) => s + (i.price * i.qty - i.discount), 0);

    let newSubtotal: number | undefined;
    let newTax: number | undefined;
    let newTotal: number | undefined;
    if (!isFullCancel) {
      const remainingItems = activeItems.filter((i: any) => !cancelSelectedItemIds.includes(i.id));
      const remainingItemsSubtotal = remainingItems.reduce((s: number, i: any) => s + (i.price * i.qty - i.discount), 0);
      ({ newSubtotal, newTax, newTotal } = partialCancelTotals({
        remainingItemsSubtotal, discount: order.discount, taxRate, deliveryFee: order.deliveryFee,
      }));
    }

    setCancelSubmitting(true);
    try {
      await cancellationRequestService.create(order.id, {
        itemIds: isFullCancel ? undefined : cancelSelectedItemIds,
        reason: finalReason,
        approverId: cancelApproverId,
        responsibleUserId: cancelResponsibleUserId || undefined,
        penaltyAmount: cancelPenaltyAmount || undefined,
        refundAmount,
        refundMethod: cancelRefundMethodFor(order, cancelRefundMethod),
        newSubtotal, newTax, newTotal,
      });
      toast.success("Cancellation request sent for approval");
      setMyPendingCancelOrderIds(prev => new Set(prev).add(order.id));
      setShowModifyOrder(null);
      setModifyCancelReason(""); setModifyCancelCustomReason("");
      setCancelSelectedItemIds([]); setCancelApproverId(""); setCancelResponsibleUserId(""); setCancelPenaltyAmount(0); setCancelRefundMethod("cash");
      loadApiOrders();
    } catch (err: any) {
      toast.error(err.message || "Failed to send cancellation request");
    } finally {
      setCancelSubmitting(false);
    }
  }, [modifyCancelReason, modifyCancelCustomReason, cancelApproverId, cancelResponsibleUserId, cancelPenaltyAmount, cancelRefundMethod, cancelSelectedItemIds, taxRate, loadApiOrders]);

  // FIX 3A: Filter by tags
  const filteredMenu = useMemo(() => {
    let items = foodMenuItems.filter((item) => item.available);
    if (activeTag) {
      items = items.filter((i) => (i as any).tags?.includes(activeTag.toLowerCase()));
    }
    if (activeCategory !== "All") items = items.filter((i) => i.category === activeCategory);
    if (activeMeal) items = items.filter((i) => i.mealTypeIds?.includes(activeMeal));
    if (search) items = items.filter((i) => i.name.toLowerCase().includes(search.toLowerCase()) || (i.code ?? "").toLowerCase().includes(search.toLowerCase()));
    return items;
  }, [activeCategory, activeMeal, search, activeTag, foodMenuItems]);
  // Meal chips: only meal types some dish is tagged with, in serving order (all-day ones last).
  const mealChips = useMemo(
    () => mealTimes
      .filter((m) => foodMenuItems.some((i) => i.mealTypeIds?.includes(m.id)))
      .sort((a, b) => (a.hours?.open ?? "99").localeCompare(b.hours?.open ?? "99")),
    [mealTimes, foodMenuItems],
  );

  const filteredCustomers = effectiveCustomers.filter((c: any) =>
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) || (c.phone || '').includes(customerSearch)
  );
  const selectedCustomerData = effectiveCustomers.find((c: any) => c.id === selectedCustomer);

  const handleTagClick = (tag: string) => {
    if (tag === "Online") { setOrderType("Online"); setActiveTag(null); }
    else setActiveTag(activeTag === tag ? null : tag);
  };

  const handleOrderTypeChange = (type: OrderType) => {
    setOrderType(type);
    setTableNumber(null);
    setDeliveryAddress("");
    setDeliveryPhone("");
    setRider("Self Pickup");
    setSelectedRiderId("");
  };

  const addToCart = (item: typeof foodMenuItems[0]) => {
    if (!isServedAt(item.mealTypeIds, mealTimes, pktMinuteNow())) {
      toast.error(`${item.name} is not available now — served ${servingLabel(item.mealTypeIds, mealTimes)}`);
      return;
    }
    const hasVariants = (item as any).variants && (item as any).variants.length > 0;
    const itemModifiers = (item as any).modifiers?.filter((m: any) => m.status === "active") || [];
    const hasModifiers = itemModifiers.length > 0;
    if (!hasVariants && !hasModifiers) {
      const avail = calculateFoodAvailability((item as any).recipes || [], null, ingredientStockMap, productionStockMap);
      if (avail.isRestricted && avail.availableQuantity === 0) {
        toast.error(`Cannot add ${item.name} — out of stock based on ingredient stock`);
        return;
      }
      const itemPrice = resolvePrice(item, orderType);
      setCart(prev => {
        const existing = prev.find(c => c.name === item.name && (!c.modifiers || c.modifiers.length === 0));
        if (existing) return prev.map(c => c === existing ? { ...c, qty: c.qty + 1 } : c);
        return [...prev, { id: `${item.id}-${Date.now()}`, name: item.name, price: itemPrice, qty: 1, discount: 0, modifiers: [], cookingTime: (item as any).cookingTime || 0, menuItemId: item.id }];
      });
      toast.success(`${item.name} added`);
      return;
    }
    if (expandedItemId === item.id) {
      setExpandedItemId(null);
      setPendingItem(null);
      setSelectedVariant(null);
    } else {
      setExpandedItemId(item.id);
      setPendingItem(item);
      setSelectedModifierQtys({});
      // Default to the largest (highest-priced) size, not no selection -- the header price
      // shown here is otherwise the item's own base price field, which a receipt can't tell
      // apart from a real variant. Staff can still tap a different size chip to override.
      const variants = (item as any).variants as { name: string; price: number }[] | undefined;
      const largest = variants && variants.length > 0
        ? [...variants].sort((a, b) => Number(b.price) - Number(a.price))[0]
        : null;
      setSelectedVariant(largest?.name ?? null);
    }
  };

  const confirmAddToCart = () => {
    if (!pendingItem) return;
    const variants = (pendingItem as any).variants || [];
    const selectedVariantObj = selectedVariant ? variants.find((v: any) => v.name === selectedVariant) : null;
    const selectedVarId = selectedVariantObj?.id;

    if (selectedVariantObj) {
      const avail = calculateFoodAvailability((pendingItem as any).recipes || [], selectedVariantObj.id, ingredientStockMap, productionStockMap);
      if (avail.isRestricted && avail.availableQuantity === 0) {
        toast.error(`${pendingItem.name} (${selectedVariantObj.name}) is out of stock based on ingredient stock`);
        return;
      }
    } else if (variants.length === 0) {
      const avail = calculateFoodAvailability((pendingItem as any).recipes || [], null, ingredientStockMap, productionStockMap);
      if (avail.isRestricted && avail.availableQuantity === 0) {
        toast.error(`${pendingItem.name} is out of stock based on ingredient stock`);
        return;
      }
    }

    const itemMods: any[] = (pendingItem as any).modifiers || modifiers;
    const modifiersCost = Object.entries(selectedModifierQtys).reduce((sum, [mId, modQty]) => {
      const mod = itemMods.find((m: any) => m.id === mId || m.modifierId === mId) || modifiers.find((m: any) => m.id === mId);
      const unitPrice = resolveModifierPrice(mod, selectedVarId);
      return sum + (unitPrice * modQty);
    }, 0);

    const variantPrice = selectedVariantObj ? resolvePrice(selectedVariantObj, orderType) : resolvePrice(pendingItem, orderType);
    const variantLabel = selectedVariant ? ` (${selectedVariant})` : "";

    setCart((prev) => {
      const fullName = `${pendingItem.name}${variantLabel}`;
      const modKey = Object.entries(selectedModifierQtys).map(([k, v]) => `${k}:${v}`).sort().join("-");
      const existingIdx = prev.findIndex((c) => c.name === fullName && (c.modifiers?.sort().join("-") || "") === modKey);
      if (existingIdx >= 0 && Object.keys(selectedModifierQtys).length === 0) return prev.map((c, i) => i === existingIdx ? { ...c, qty: c.qty + 1 } : c);
      
      const modLabels = Object.entries(selectedModifierQtys).map(([mId, modQty]) => {
        const mod = itemMods.find((m: any) => m.id === mId || m.modifierId === mId) || modifiers.find((m: any) => m.id === mId);
        const name = mod?.name || "";
        const unitPrice = resolveModifierPrice(mod, selectedVarId);
        const pricePart = unitPrice > 0 ? ` (+Rs.${unitPrice * modQty})` : "";
        return modQty > 1 ? `${name} x${modQty}${pricePart}` : `${name}${pricePart}`;
      });

      const modifierIds = Object.entries(selectedModifierQtys).map(([mId, modQty]) => ({
        modifierId: mId,
        qty: modQty,
      }));

      return [...prev, {
        id: `${pendingItem.id}-${Date.now()}`, name: fullName,
        price: variantPrice + modifiersCost, qty: 1, discount: 0,
        modifiers: modLabels,
        modifierIds,
        cookingTime: (pendingItem as any).cookingTime || 0,
        menuItemId: pendingItem.id, variantId: selectedVariantObj?.id || null,
      }];
    });
    setShowModifiers(false);
    setPendingItem(null);
    setExpandedItemId(null);
    setSelectedVariant(null);
    setSelectedModifierQtys({});
  };

  const addDirectToCart = () => {
    if (!pendingItem) return;
    // "Without Extras" only means "skip modifiers" -- it must still respect whichever size is
    // selected (now defaulted to the largest, see addToCart's open branch), exactly like
    // confirmAddToCart does. This previously always used the item's raw base price and never
    // set variantId at all, regardless of the size chip shown as selected -- so an order placed
    // this way had no recorded variant, and its receipt/cost couldn't tell which size was sold.
    const variants = (pendingItem as any).variants || [];
    const selectedVariantObj = selectedVariant ? variants.find((v: any) => v.name === selectedVariant) : null;
    const itemPrice = selectedVariantObj ? resolvePrice(selectedVariantObj, orderType) : resolvePrice(pendingItem, orderType);
    const variantLabel = selectedVariant ? ` (${selectedVariant})` : "";
    setCart((prev) => {
      const fullName = `${pendingItem.name}${variantLabel}`;
      const existing = prev.find((c) => c.name === fullName && (!c.modifiers || c.modifiers.length === 0));
      if (existing) return prev.map((c) => c === existing ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, {
        id: `${pendingItem.id}-${Date.now()}`, name: fullName, price: itemPrice, qty: 1, discount: 0,
        modifiers: [], cookingTime: (pendingItem as any).cookingTime || 0,
        menuItemId: pendingItem.id, variantId: selectedVariantObj?.id || null,
      }];
    });
    setShowModifiers(false);
    setPendingItem(null);
    setExpandedItemId(null);
    setSelectedVariant(null);
    setSelectedModifierQtys({});
  };

  const updateQty = (id: string, delta: number) => setCart((prev) => prev.map((c) => c.id === id ? { ...c, qty: Math.max(1, c.qty + delta) } : c));
  const updateItemDiscount = (id: string, discount: number) => setCart((prev) => prev.map((c) => c.id === id ? { ...c, discount: Math.max(0, discount) } : c));
  const removeItem = (id: string) => setCart((prev) => prev.filter((c) => c.id !== id));
  /** A deal redemption is one unit — removing any of its lines removes all of
   *  them, or a cashier could keep half a Fixed Bundle at its bundle price. */
  const removeDealGroup = (dealLineId: string) => setCart((prev) => prev.filter((c) => c.dealLineId !== dealLineId));

  const updateItemNotes = (id: string, notes: string) => setCart((prev) => prev.map((c) => c.id === id ? { ...c, notes } : c));

  /** The cart table's actual render rows: a plain item is its own row, but
   *  every CartItem sharing a dealLineId collapses into one row — the deal's
   *  quantity and discount are fixed by its configuration, not something a
   *  cashier edits line by line, and the group's combined total is what
   *  should read as "the deal price" rather than components that don't
   *  individually add up to anything meaningful. */
  const cartDisplayRows = useMemo(() => {
    const rows: ({ kind: "plain"; item: CartItem } | { kind: "deal"; dealLineId: string; dealName: string; items: CartItem[] })[] = [];
    const seenLineIds = new Set<string>();
    for (const item of cart) {
      if (item.dealLineId) {
        if (seenLineIds.has(item.dealLineId)) continue;
        seenLineIds.add(item.dealLineId);
        rows.push({
          kind: "deal",
          dealLineId: item.dealLineId,
          dealName: item.dealName || "Deal",
          items: cart.filter((c) => c.dealLineId === item.dealLineId),
        });
      } else {
        rows.push({ kind: "plain", item });
      }
    }
    return rows;
  }, [cart]);

  const itemsSubtotal = Math.round(cart.reduce((s, c) => s + (c.price * c.qty) - (c.discount || 0), 0));
  const dealDiscount = Math.round(dealPreview?.amount ?? 0);
  // Loyalty points: one more discount on the food. Only on a NEW order for a known customer, with no line
  // deal in the cart (one discount per order); the server re-checks every figure.
  const cartHasLineDeal = cart.some((c) => !!c.dealId);
  const { data: loyalty } = useQuery({
    queryKey: ["loyalty-customer", selectedCustomer],
    queryFn: () => loyaltyService.getCustomer(selectedCustomer),
    enabled: !!selectedCustomer && !loadedOrderId && isOnline(),
    staleTime: 0,
    retry: false,
  });
  const rewardLine = cart.find((c) => c.rewardId);
  const hasOtherDiscount = cartHasLineDeal || orderDiscount > 0 || cart.some((c) => c.discount > 0);
  const pointsEligible = !!loyalty?.enabled && !loadedOrderId && !cartHasLineDeal && !rewardLine && isOnline(); // points need the server, so never queued offline
  const maxPoints = pointsEligible && loyalty
    ? maxRedeemablePoints(loyalty.availablePoints, Math.max(0, itemsSubtotal - orderDiscount - dealDiscount), loyalty)
    : 0;
  const usedPoints = pointsEligible ? Math.min(redeemPoints, maxPoints) : 0;
  const pointsDiscount = loyalty && usedPoints > 0 ? rupeesForPoints(usedPoints, loyalty.redeemRupeesPer100) : 0;
  useEffect(() => { setRedeemPoints(0); }, [selectedCustomer, loadedOrderId]);
  // A reward belongs to the customer it was added for, and is the order's only discount.
  const rewardFor = useRef("");
  useEffect(() => {
    if (!rewardLine) return;
    const reason = loadedOrderId || rewardFor.current !== selectedCustomer ? "the customer changed" : hasOtherDiscount ? "only one discount fits an order" : null;
    if (!reason) return;
    setCart((prev) => prev.filter((c) => !c.rewardId));
    toast.info(`Free reward removed: ${reason}`);
  }, [rewardLine, selectedCustomer, loadedOrderId, hasOtherDiscount]);
  const addReward = (r: RewardView) => {
    rewardFor.current = selectedCustomer;
    setRedeemPoints(0);
    setCart((prev) => [...prev.filter((c) => !c.rewardId), {
      id: `reward-${Date.now()}`, name: `${r.name} (Free reward)`, price: 0, qty: 1, discount: 0, modifiers: [],
      menuItemId: r.menuItemId, variantId: r.variantId, rewardId: r.id, rewardPoints: r.points,
    }]);
  };
  const subtotal = Math.max(0, Math.round(itemsSubtotal - orderDiscount - dealDiscount - pointsDiscount));
  const tax = Math.round(subtotal * taxRate);
  const total = Math.round(subtotal + tax);
  const netPayable = Math.max(0, Math.round(total - loadedAdvancePayment));

  /** One string capturing everything an "Update Order" would actually send.
   *  Compared against the snapshot taken when a running order was loaded, so
   *  Update can stay disabled until something genuinely changed.
   *
   *  Re-sending an untouched order is NOT a harmless no-op server-side:
   *  updateOrder deletes and recreates every OrderItem row, re-runs deal
   *  revalidation, and re-resolves the order-level discount — so a stray click
   *  churns the order, its kitchen tickets and its money for nothing.
   *
   *  Mirrors DealForm.tsx's formFingerprint/savedFingerprint pattern: adding a
   *  new editable field means adding it to this one object. */
  const cartFingerprint = useMemo(() => JSON.stringify({
    items: cart.map((c) => [
      (c as any).menuItemId ?? null,
      (c as any).variantId ?? null,
      c.qty,
      c.price,
      c.discount,
      (c.modifiers ?? []).join("|"),
      c.dealLineId ?? null,
      c.notes ?? "",
    ]),
    orderType, tableNumber, deliveryAddress, selectedCustomer, isUrgent, orderDiscount,
  }), [cart, orderType, tableNumber, deliveryAddress, selectedCustomer, isUrgent, orderDiscount]);

  const loadedFingerprint = useRef<string | null>(null);
  // Baseline is captured AFTER the render that populated the cart from the
  // order, so it reflects the loaded state rather than whatever preceded it —
  // same reason DealForm takes its baseline when `formReady` flips.
  useEffect(() => {
    loadedFingerprint.current = loadedOrderId ? cartFingerprint : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedOrderId]);

  /** A loaded running order that the cashier has actually modified. A null
   *  baseline (the effect above hasn't run yet) counts as NOT dirty, so the
   *  button can't flicker enabled for a frame on load. */
  const hasUnsavedOrderChanges =
    loadedOrderId !== null &&
    loadedFingerprint.current !== null &&
    loadedFingerprint.current !== cartFingerprint;

  /** Place Order needs items. Update Order needs items AND a real change. */
  const canSubmitOrder = cart.length > 0 && (loadedOrderId === null || hasUnsavedOrderChanges);

  // Ask the server what order-level discount this cart earns, debounced so a
  // burst of cart edits costs one call. The basis is itemsSubtotal, NOT
  // `subtotal` — createOrder resolves the deal before the manual "extra
  // discount" is applied, and this preview only means anything if it mirrors
  // that exactly. The order payload still sends `discount: orderDiscount`
  // (manual only); the server adds the deal amount on top itself.
  //
  // Skipped entirely once the cart already has a line-item deal (Combo/Option
  // Combo/%Discount/Buy X Get Y) in it: createOrder now refuses to stack a
  // Min Spend/Promo Code discount on top of one (single-discount-per-order
  // rule), so previewing one here would show staff a total that's lower than
  // what actually gets charged at checkout.
  useEffect(() => {
    // A free reward is the order's one discount too, so the server adds no Minimum Spend deal beside it.
    const hasLineDeal = cart.some((c) => !!c.dealId || !!c.rewardId);
    // Also skipped while offline — this is a real round trip (the discount rule lives
    // server-side, not something cached client-side like a line-item deal's price), so it would
    // just fail-and-swallow to null anyway. Skipping outright avoids a doomed request every 400ms
    // of cart editing, and dealPreviewUnavailableOffline (rendered near the totals) tells staff
    // why no Promo/Min-Spend discount is showing instead of it silently vanishing.
    if (itemsSubtotal <= 0 || hasLineDeal || !isOnline()) { setDealPreview(null); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      orderService
        .validateCoupon({
          subtotal: itemsSubtotal, orderType, customerId: selectedCustomer || undefined,
          items: cart.map((c) => ({ menuItemId: c.menuItemId, amount: c.price * c.qty - (c.discount || 0) })),
        })
        .then((res) => { if (!cancelled) setDealPreview(res); })
        .catch(() => { if (!cancelled) setDealPreview(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [itemsSubtotal, orderType, cart, selectedCustomer]);
  const dealPreviewUnavailableOffline = !useIsOnline() && itemsSubtotal > 0 && !cart.some((c) => !!c.dealId);

  const entriesTotal = Math.round(paymentEntries.reduce((s, e) => s + e.amount, 0));
  const totalPaid = entriesTotal;
  const totalDue = Math.max(0, Math.round(netPayable - entriesTotal));
  const finalizeChange = entriesTotal > netPayable ? Math.round(entriesTotal - netPayable) : 0;

  const isPaymentSufficient = (totalPaid + loadedAdvancePayment) >= total;

  const isDeliveryCOD     = orderType === "Delivery" && deliveryPayMode === "cod"     && !loadedAdvancePayment;
  const isDeliveryAdvance = orderType === "Delivery" && deliveryPayMode === "advance" && !loadedAdvancePayment;
  const isDeliveryPrepaid = orderType === "Delivery" && deliveryPayMode === "prepaid" && !loadedAdvancePayment;
  const advanceTotal      = Math.round(advanceEntries.reduce((s, e) => s + e.amount, 0));
  const deliveryBalance   = Math.max(0, Math.round(total - advanceTotal));
  const isAdvanceSufficient = isDeliveryAdvance
    ? advanceEntries.length > 0 && advanceTotal > 0 && advanceTotal < total
    : true;

  const applyRunningOrder = (orderId: string) => {
    const order = allOrdersData.find((o) => o.id === orderId);
    if (!order) return;
    setCart(order.items.map((item) => ({ ...item, id: `${item.id}-${Date.now()}` })));
    setOrderType(order.type);
    setSelectedCustomer(effectiveCustomers.find((c) => c.name === order.customer)?.id || "");
    if (order.tableNumber) setTableNumber(order.tableNumber);
    if (order.deliveryAddress) setDeliveryAddress(order.deliveryAddress);
    setLoadedOrderId(orderId);
    setSelectedRunningOrder(orderId);
    orderStartTime.current = Date.now();
  };

  const loadRunningOrder = (orderId: string) => {
    if (myPendingCancelOrderIds.has(orderId)) {
      toast.error("This order has a pending cancellation request and cannot be modified");
      return;
    }
    // Clicking a different order (or a plain cart's worth of items) would
    // overwrite the cart wholesale. Only ask when there is something real to
    // lose: unsaved edits to the order already open, or an un-placed cart.
    if (orderId !== loadedOrderId) {
      const losingEdits = hasUnsavedOrderChanges;
      const losingNewCart = !loadedOrderId && cart.length > 0;
      if (losingEdits || losingNewCart) {
        setConfirmPrompt({
          title: "Discard current cart?",
          description: losingEdits
            ? `Unsaved changes to ${(allOrdersData as any[]).find((o) => o.id === loadedOrderId)?.orderNumber || "the open order"} will be lost. The order itself stays active.`
            : `${cart.length} un-placed item${cart.length === 1 ? "" : "s"} in the cart will be removed.`,
          confirmLabel: "Open Order",
          onConfirm: () => applyRunningOrder(orderId),
        });
        return;
      }
    }
    applyRunningOrder(orderId);
  };

  const cancelOrder = () => {
    setCart([]);
    setOrderDiscount(0);
    setLoadedOrderId(null);
    setSelectedRunningOrder(null);
    setTableNumber(null);
    setDeliveryAddress("");
    setDeliveryPhone("");
    setRider("Unassigned");
    setSelectedRiderId("");
    setSelectedCustomer("");
    setLoadedAdvancePayment(0);
    setLoadedAdvanceMethod("");
    setLoadedReservationId(null);
    setIsUrgent(false);
    orderStartTime.current = Date.now();
    localStorage.setItem("ovenisto-pos-cart", JSON.stringify({ cart: [], status: "idle", timestamp: Date.now() }));
  };

  /** Clear, as the cart's own button fires it. `cancelOrder` is also called
   *  internally right after a sale completes, which must never prompt — hence
   *  the wrapper rather than a guard inside cancelOrder itself.
   *
   *  Detaching a loaded running order looks identical to cancelling it from
   *  the cashier's side (the cart empties, the order vanishes from the cart
   *  panel), so it is worth one confirm. The order itself is untouched either
   *  way — it stays live in Order Monitor and on the kitchen board. */
  const handleClearCart = () => {
    if (cart.length === 0 && !loadedOrderId) return;
    if (loadedOrderId) {
      const orderNo = (allOrdersData as any[]).find((o) => o.id === loadedOrderId)?.orderNumber || "this order";
      setConfirmPrompt({
        title: `Stop editing ${orderNo}?`,
        description: hasUnsavedOrderChanges
          ? "Your unsaved changes will be discarded. The order is NOT cancelled — it stays active in Live orders."
          : "The order is NOT cancelled — it stays active in Live orders.",
        confirmLabel: "Stop Editing",
        onConfirm: cancelOrder,
      });
      return;
    }
    cancelOrder();
  };

  const saveDraft = () => {
    if (cart.length === 0) { toast.error("Add items first"); return; }
    // A draft is a local, un-placed order. Drafting an order that is already
    // live in the kitchen would fork it into a phantom duplicate: the draft
    // could later be "placed" as a brand-new order while the original is still
    // running, billing the customer twice for the same food.
    if (loadedOrderId) {
      const orderNo = (allOrdersData as any[]).find((o) => o.id === loadedOrderId)?.orderNumber || "This order";
      toast.error(`${orderNo} is already placed — use Update Order instead. Drafts are for orders that haven't been sent to the kitchen yet`);
      return;
    }
    const draft: DraftOrder = {
      id: `DRAFT-${Date.now()}`, items: [...cart], customer: selectedCustomerData?.name || "Walk-in", orderType,
      tableNumber: tableNumber || undefined, deliveryAddress: deliveryAddress || undefined, phone: deliveryPhone || undefined, createdAt: new Date(),
    };
    setDrafts((p) => [...p, draft]);
    toast.success("Draft saved");
    cancelOrder();
  };

  const loadDraft = (draft: DraftOrder) => {
    setCart(draft.items);
    setOrderType(draft.orderType);
    setTableNumber(draft.tableNumber || null);
    setDeliveryAddress(draft.deliveryAddress || "");
    setSidebarTab("running");
    setDrafts((p) => p.filter((d) => d.id !== draft.id));
  };

  const validateOrder = () => {
    if (cart.length === 0) { toast.error("Add items to order first"); return false; }
    if (orderType === "Dine In" && !tableNumber) { toast.error("Select a table number"); return false; }
    if (orderType === "Delivery") {
      const activePhone = (selectedCustomerData as any)?.phone || deliveryPhone;
      if (!deliveryAddress || !deliveryAddress.trim()) {
        toast.error("Delivery address is required");
        return false;
      }
      if (!activePhone || !activePhone.trim()) {
        toast.error("Customer phone number is required");
        return false;
      }
      if (!isValidPakistaniPhone(activePhone)) {
        toast.error("Customer phone number must be 11 digits (03XX-XXXXXXX)");
        return false;
      }
    }
    return true;
  };

  const handlePlaceOrder = () => {
    if (!validateOrder()) return;
    // Go directly to payment — pre-fill exact amount for fastest checkout
    setFinalizeMethod("Cash");
    setGivenAmount(Math.round(netPayable));
    setPaymentEntries([]);
    setIsSplitMode(false);
    setSplitMethod("Cash");
    setSplitAmount(0);
    setSendSMS(false);
    setDeliveryPayMode("cod");
    setAdvanceEntries([]);
    setAdvanceMethod("Cash");
    setAdvanceAmount(0);
    setShowFinalizeSale(true);
  };

  const confirmPlaceOrder = () => {
    setShowConfirmOrder(false);
    setFinalizeMethod("Cash");
    setGivenAmount(Math.round(netPayable));
    setPaymentEntries([]);
    setIsSplitMode(false);
    setSplitMethod("Cash");
    setSplitAmount(0);
    setSendSMS(false);
    setDeliveryPayMode("cod");
    setAdvanceEntries([]);
    setAdvanceMethod("Cash");
    setAdvanceAmount(0);
    setShowFinalizeSale(true);
  };

  const addPaymentEntry = () => {
    const amt = Math.round(givenAmount > 0 ? givenAmount : totalDue);
    if (amt <= 0) { toast.error("Enter a valid payment amount"); return; }
    const nextTotal = entriesTotal + amt;
    setPaymentEntries(prev => [...prev, { id: `pay-${Date.now()}`, method: finalizeMethod, amount: amt }]);
    setGivenAmount(Math.max(0, Math.round(netPayable - nextTotal)));
  };

  const removePaymentEntry = (id: string) => {
    setPaymentEntries(prev => {
      const updated = prev.filter(e => e.id !== id);
      const newTotal = updated.reduce((s, e) => s + e.amount, 0);
      setGivenAmount(Math.max(0, Math.round(netPayable - newTotal)));
      return updated;
    });
  };

  const handleFinalizeSubmit = async () => {
    if (orderType === "Delivery") {
      const activePhone = (selectedCustomerData as any)?.phone || deliveryPhone;
      if (!deliveryAddress || !deliveryAddress.trim()) {
        toast.error("Delivery address is required");
        return;
      }
      if (!activePhone || !activePhone.trim()) {
        toast.error("Customer phone number is required");
        return;
      }
      if (!isValidPakistaniPhone(activePhone)) {
        toast.error("Customer phone number must be 11 digits (03XX-XXXXXXX)");
        return;
      }
    }

    if (isDeliveryAdvance) {
      if (advanceEntries.length === 0 || advanceTotal <= 0) {
        toast.error("Enter advance payment amount and method");
        return;
      }
      if (advanceTotal >= total) {
        toast.error("Advance cannot equal or exceed the total. Use Full Prepaid instead");
        return;
      }
    } else if (orderType !== "Delivery" && totalPaid < netPayable) {
      toast.error(`Full payment required (Rs. ${netPayable.toLocaleString()}). Remaining balance must be 0`);
      return;
    }

    setIsSubmitting(true);

    let payMethodStr: string;
    let finalAdvancePayment: number = loadedAdvancePayment;

    if (orderType === "Delivery" && !loadedAdvancePayment) {
      if (deliveryPayMode === "cod") {
        payMethodStr = "Cash on Delivery";
        finalAdvancePayment = 0;
      } else if (deliveryPayMode === "advance") {
        payMethodStr = advanceEntries.length > 0
          ? advanceEntries.map(e => `Advance (${e.method}): Rs.${e.amount}`).join(", ")
          : `Advance (${advanceMethod}): Rs.0`;
        finalAdvancePayment = advanceTotal;
      } else {
        payMethodStr = paymentEntries.length > 0 ? settledPaymentMethod(paymentEntries, netPayable) : finalizeMethod;
        finalAdvancePayment = 0;
      }
    } else {
      // Every added row counts (this used to store only the last chip tapped, so a Cash + JazzCash sale
      // was booked entirely as JazzCash), and the change handed back is taken off before saving —
      // Cash Hub books each "Method: Rs.X" part exactly as written.
      const settled = settlePaymentEntries(paymentEntries, netPayable);
      payMethodStr = settled.length > 0 ? buildPaymentMethodString(settled) : finalizeMethod;
      if (loadedAdvancePayment > 0) {
        payMethodStr = [
          `Advance (${loadedAdvanceMethod}): Rs.${loadedAdvancePayment}`,
          ...settled.map((p) => `Net (${p.method}): Rs.${p.amount}`),
        ].join(", ");
      }
      finalAdvancePayment = loadedAdvancePayment;
    }

    let finalOrderNumber = "";

    if (loadedOrderId) {
      const loadedOrder = (allOrdersData as any[]).find((o) => o.id === loadedOrderId);
      if (loadedOrder?.hasPendingCancellationRequest) {
        toast.error("Cannot pay for or update order while a cancellation request is pending approval");
        return;
      }
    }

    try {
      markMine();
      // ── Create the order, or full-update the one loaded for editing ──
      const orderPayload = {
        customerId: selectedCustomer || undefined,
        customerName: selectedCustomerData?.name || "Walk-in",
        phone: (selectedCustomerData as any)?.phone || deliveryPhone || undefined,
        type: orderType,
        items: cart.filter((c) => !c.rewardId).map((c) => ({
          menuItemId: (c as any).menuItemId || null,
          variantId: (c as any).variantId || null,
          name: c.name, price: c.price, qty: c.qty, discount: c.discount,
          modifiers: c.modifiers || [], modifierIds: (c as any).modifierIds || [], cookingTime: c.cookingTime || null, notes: c.notes || null,
          dealId: c.dealId || null, dealName: c.dealName || null, dealLineId: c.dealLineId || null,
          dealGroupId: c.dealGroupId || null, dealRole: c.dealRole || null,
        })),
        subtotal: itemsSubtotal, discount: orderDiscount, tax, total,
        advancePayment: finalAdvancePayment || undefined,
        paymentMethod: payMethodStr,
        staffName: selectedStaff || user?.name,
        tableNumber: orderType === "Dine In" ? tableNumber || null : null,
        deliveryAddress: orderType === "Delivery" ? deliveryAddress : undefined,
        isUrgent,
        customerType: (selectedCustomerData as any)?.customerType || "walk-in",
        orderSource: "pos" as const,
        // A booking paid off here: the server puts its tracked advance on this order, so Cash Hub
        // credits this cashier only with what they collect now.
        ...(loadedReservationId && !loadedOrderId ? { reservationId: loadedReservationId } : {}),
        // Loyalty points spent: the server takes them off the balance and adds the rupees to the order discount.
        ...(usedPoints > 0 && !loadedOrderId ? { redeemPoints: usedPoints } : {}),
        ...(rewardLine && !loadedOrderId ? { rewardId: rewardLine.rewardId } : {}),
      };

      if (loadedOrderId) {
        const updated = await orderService.updateOrder(loadedOrderId, orderPayload);
        finalOrderNumber = updated.orderNumber || (allOrdersData as any[]).find((x) => x.id === loadedOrderId)?.orderNumber || "Updated";
        toast.success(`Order ${finalOrderNumber} updated`);
      } else {
        // Precompute the online-only side-effect inputs BEFORE the network call — needed either
        // way (fire immediately if online, or deferred into the offline queue's postSync if not),
        // so this table lookup only happens once regardless of which path createOrder takes.
        let targetTable: (typeof backendTables)[number] | undefined;
        let tableGuests = 0;
        let tableWasAlreadyOccupied = false;
        if (orderType === "Dine In" && tableNumber) {
          targetTable = backendTables.find((t) => Number(t.number) === tableNumber);
          if (targetTable) {
            tableGuests = dineInGuests || targetTable.capacity || 2;
            tableWasAlreadyOccupied = targetTable.status === "occupied";
          }
        }

        const created = await orderService.createOrder(orderPayload, {
          sourceScreen: "pos",
          postSync: {
            ...(loadedReservationId ? { completeReservationId: loadedReservationId } : {}),
            ...(targetTable
              ? {
                  occupyTable: { tableId: targetTable.id, guests: tableGuests },
                  // Only clear self-order state when this order newly occupies the table (a new
                  // sitting) — not on a 2nd/3rd order rung in during an already-occupied,
                  // possibly self-order-active sitting.
                  ...(!tableWasAlreadyOccupied ? { endSelfOrderSessionForTableId: targetTable.id } : {}),
                }
              : {}),
            ...(orderType === "Delivery" && selectedRiderId
              ? { assignRider: { riderId: selectedRiderId, estimatedTime: 30 } }
              : {}),
          },
        });
        finalOrderNumber = created.orderNumber;

        if (created.isQueuedOffline) {
          // The three side effects above are deferred (via postSync) until the sync engine
          // replays them against the real order id — firing them now against a fake offline id
          // would just harmlessly 404 and never actually happen.
          toast.warning(`Offline — order ${created.orderNumber} queued, will sync automatically`);
          setLoadedReservationId(null);
        } else {
          setApiOrders(prev => [normalizeApiOrder(created), ...prev]);
          if (loadedReservationId) {
            reservationService.update(loadedReservationId, { status: "completed", orderId: created.id }).catch(() => {});
            setLoadedReservationId(null);
          }
          if (targetTable) {
            tableService.updateTable(targetTable.id, {
              status: "occupied",
              currentOrderId: `${Date.now()}:${tableGuests}`
            }).catch(() => {});
            if (!tableWasAlreadyOccupied) {
              tableService.notifySelfOrderSessionEnded(targetTable.id).catch(() => {});
            }
          }
          if (orderType === "Delivery" && selectedRiderId) {
            deliveryService.assignRider({ orderId: created.id, riderId: selectedRiderId, estimatedTime: 30 })
              .catch(() => {});
          }
          toast.success(`Order ${finalOrderNumber} placed. Net payable: Rs. ${netPayable.toLocaleString()}`);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to save order");
      setIsSubmitting(false);
      return;
    } finally {
      setIsSubmitting(false);
    }

    localStorage.setItem("ovenisto-pos-cart", JSON.stringify({ cart: [], status: "completed", timestamp: Date.now() }));

    const slipItems = cartDisplayRows.map((row) => {
      if (row.kind === "deal") {
        const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
        const disc = row.items.reduce((s, i) => s + i.discount, 0);
        return {
          name: row.dealName,
          qty: 1,
          price: gross,
          discount: disc,
          dealName: row.dealName,
          dealItemsLabel: row.items.map((i) => `${i.qty}x ${i.name}`).join(", "),
        };
      }
      return {
        id: row.item.id,
        name: row.item.name,
        qty: row.item.qty,
        price: row.item.price,
        discount: row.item.discount,
        modifiers: row.item.modifiers,
        notes: row.item.notes,
        cookingTime: row.item.cookingTime,
        dealName: (row.item as any).dealName,
      };
    });

    const slipData: PlacedOrderSlipData = {
      orderNumber: finalOrderNumber,
      orderType,
      tableNumber: tableNumber || null,
      customerName: selectedCustomerData?.name || "Walk-in",
      customerPhone: (selectedCustomerData as any)?.phone || deliveryPhone || undefined,
      customerAddress: deliveryAddress || undefined,
      staffName: selectedStaff || user?.name,
      items: slipItems,
      subtotal: itemsSubtotal,
      discount: orderDiscount + dealDiscount + pointsDiscount,
      tax,
      total,
      advancePayment: finalAdvancePayment || undefined,
      netPayable,
      paymentMethod: payMethodStr,
      dateStr: new Date().toLocaleDateString(),
      timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      restaurantName: effectiveSettings.restaurantName || "OVENISTO",
      restaurantAddress: effectiveSettings.address || undefined,
      restaurantPhone: effectiveSettings.phone || undefined,
      currency: effectiveSettings.currency || "Rs.",
      isUrgent,
    };

    setKotOrderNumber(finalOrderNumber);
    setKotItems([...cart]);
    setKotOrderType(orderType);
    setKotTableNumber(tableNumber);
    setKotStaffName(selectedStaff);
    setPlacedOrderSlip(slipData);
    setShowFinalizeSale(false);
    setShowOrderPlacedModal(true);
    cancelOrder();
    loadApiOrders();
  };

  const handleCreateFutureSale = async () => {
    if (cart.length === 0) { toast.error("Add items to cart first"); return; }
    if (!selectedCustomer) { toast.error("Select a customer for future sale"); return; }
    if (!futureScheduledDate) { toast.error("Select a scheduled date"); return; }
    if (!futureScheduledTime) { toast.error("Select a scheduled time"); return; }
    if (usedPoints > 0) { toast.error("Remove the loyalty points to schedule a future sale"); return; }
    if (rewardLine) { toast.error("Remove the free reward to schedule a future sale"); return; }

    try {
      const created = await orderService.createOrder({
        customerName: selectedCustomerData?.name || "Walk-in",
        phone: selectedCustomerData?.phone || deliveryPhone || undefined,
        type: orderType,
        items: cart.map(c => ({
          menuItemId: (c as any).menuItemId || null,
          variantId: (c as any).variantId || null,
          name: c.name, price: c.price, qty: c.qty, discount: c.discount,
          modifiers: c.modifiers || [], cookingTime: c.cookingTime || null,
          dealId: c.dealId || null, dealName: c.dealName || null, dealLineId: c.dealLineId || null,
          dealGroupId: c.dealGroupId || null, dealRole: c.dealRole || null,
        })),
        subtotal: itemsSubtotal,
        discount: orderDiscount,
        tax,
        total,
        paymentMethod: futureAdvancePayment > 0 ? `Advance (${futureAdvanceMethod}): Rs.${futureAdvancePayment}` : "Pending",
        staffName: selectedStaff || user?.name,
        tableNumber: orderType === "Dine In" ? tableNumber || null : null,
        deliveryAddress: orderType === "Delivery" ? deliveryAddress : undefined,
        isFutureSale: true,
        scheduledDate: futureScheduledDate,
        scheduledTime: futureScheduledTime,
        futureNotes,
        advancePayment: futureAdvancePayment,
        orderSource: "pos",
      }, { sourceScreen: "pos" });
      if (created.isQueuedOffline) {
        toast.warning(`Offline — future order ${created.orderNumber} queued, will sync automatically`);
      } else {
        setApiOrders(prev => [normalizeApiOrder(created), ...prev]);
        toast.success(`Future order ${created.orderNumber} booked for ${futureScheduledDate} at ${futureScheduledTime}`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to create future order");
      return;
    }

    setShowCreateFutureSale(false);
    setFutureScheduledDate("");
    setFutureScheduledTime("");
    setFutureNotes("");
    setFutureAdvancePayment(0);
    setFutureAdvanceMethod("Cash");
    cancelOrder();
    loadApiOrders();
  };

  const loadFutureOrder = (order: Order) => {
    setCart(order.items.map(item => ({ ...item, id: `${item.id}-${Date.now()}` })));
    if (order.customer !== "Walk-in") {
      const cust = effectiveCustomers.find(c => c.name === order.customer);
      if (cust) setSelectedCustomer(cust.id);
    }
    setOrderType(order.type);
    if (order.tableNumber) setTableNumber(order.tableNumber);
    if (order.deliveryAddress) setDeliveryAddress(order.deliveryAddress);
    if (order.rider) setRider(order.rider);
    setLoadedOrderId(order.id);

    // Capture advance payment info so operator can see it in billing panel
    if (order.advancePayment && order.advancePayment > 0) {
      setLoadedAdvancePayment(order.advancePayment);
      const methodMatch = order.paymentMethod?.match(/Advance \((.+?)\)/);
      setLoadedAdvanceMethod(methodMatch ? methodMatch[1] : "Cash");
    } else {
      setLoadedAdvancePayment(0);
      setLoadedAdvanceMethod("");
    }

    handleOrderStatusUpdate(order.id, "pending");

    setShowFutureSale(false);
    toast.success(`Future order ${order.orderNumber} loaded \u2014 advance paid: Rs.${order.advancePayment || 0}`);
  };

  const loadReservationToPOSCart = (res: ReservationRecord) => {
    setLoadedReservationId(res.id);
    if (res.preOrderItems && res.preOrderItems.length > 0) {
      // Keep each line's deal identity and discount: dropping them charged a deal pre-order (e.g.
      // one booked on the website) as plain items at full price. The server re-derives deal lines
      // from these tags when the order is placed.
      const mappedItems: CartItem[] = res.preOrderItems.map((item, idx) => ({
        id: `res-${res.id}-${idx}-${Date.now()}`,
        menuItemId: item.menuItemId,
        variantId: item.variantId || null,
        name: item.name,
        price: Number(item.price),
        qty: Number(item.qty),
        discount: Number(item.discount ?? 0),
        modifiers: item.modifiers ?? [],
        modifierIds: item.modifierIds ?? [],
        notes: item.notes,
        dealId: item.dealId ?? null,
        dealName: item.dealName ?? null,
        dealLineId: item.dealLineId ?? null,
        dealGroupId: item.dealGroupId ?? null,
        dealRole: item.dealRole ?? null,
      }));
      setCart(mappedItems);
    } else {
      setCart([]);
    }

    const targetType: OrderType = res.orderType === "Delivery" ? "Delivery" : res.orderType === "Take Away" ? "Take Away" : "Dine In";
    setOrderType(targetType);

    if (res.customerName) {
      // The phone is the identity; a name alone can belong to several customers ("Awais" x4), so it is the
      // fallback only when the booking has no phone or no customer has it.
      const bookingDigits = (res.customerPhone || "").replace(/\D/g, "");
      const matchedCust =
        (bookingDigits ? effectiveCustomers.find(c => c.phone && c.phone.replace(/\D/g, "") === bookingDigits) : undefined) ||
        effectiveCustomers.find(c => c.name.toLowerCase().trim() === res.customerName.toLowerCase().trim());
      if (matchedCust) {
        setSelectedCustomer(matchedCust.id);
      }
    }
    if (res.orderType === "Delivery") {
      if (res.deliveryAddress) setDeliveryAddress(res.deliveryAddress);
      if (res.customerPhone) setDeliveryPhone(res.customerPhone);
    }

    if (res.advancePaid && Number(res.advancePaid) > 0) {
      setLoadedAdvancePayment(Number(res.advancePaid));
      setLoadedAdvanceMethod(res.paymentMethod || "Cash");
    } else {
      setLoadedAdvancePayment(0);
      setLoadedAdvanceMethod("");
    }

    setShowReservations(false);
    toast.success(`Loaded ${res.orderType || "Reservation"} for ${res.customerName} into POS cart`);
  };

  const formatPhoneNumber = (val: string): string => {
    const digitsOnly = val.replace(/\D/g, "").slice(0, 11);
    if (digitsOnly.length > 4) {
      return `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}`;
    }
    return digitsOnly;
  };

  const addNewCustomer = async () => {
    if (!newCustomer.name.trim()) { toast.error("Name is required"); return; }
    const cleanPhone = newCustomer.phone.replace(/\D/g, "");
    if (cleanPhone.length !== 11) { toast.error("Phone number must be exactly 11 digits (e.g. 0300-1234567)"); return; }
    try {
      const created = await customerService.createCustomer({
        name: newCustomer.name.trim(),
        phone: newCustomer.phone.trim(),
        email: newCustomer.email.trim() || undefined,
        address: newCustomer.address.trim() || undefined,
        customerType: newCustomer.customerType,
      });
      setApiCustomers(prev => [...prev, created]);
      setSelectedCustomer(created.id);
      toast.success(`Customer ${created.name} added`);
      setShowCustomerAdd(false);
      setNewCustomer({ name: "", phone: "", email: "", address: "", customerType: "walk-in" });
    } catch (err: any) {
      toast.error(err?.message || "Failed to add customer");
    }
  };

  const handleCustomerSelect = (customerId: string) => {
    const actualId = customerId === "walk-in" ? "" : customerId;
    setSelectedCustomer(actualId);
    const cust = effectiveCustomers.find((c) => c.id === actualId);
    if (cust) {
      if (cust.address) setDeliveryAddress(cust.address);
      if (cust.phone) setDeliveryPhone(cust.phone);
    }
  };

  const handleOpenOrderSlip = (order: any) => {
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
      staffName: order.staff,
      items: slipItems,
      subtotal: Number(order.subtotal ?? order.total ?? 0),
      discount: Number(order.discount) || 0,
      tax: Number(order.tax) || 0,
      deliveryFee: Number(order.deliveryFee) || 0,
      total: Number(order.total) || 0,
      advancePayment: order.advancePayment ? Number(order.advancePayment) : undefined,
      netPayable: Number(order.total) - Number(order.advancePayment || 0),
      paymentMethod: order.paymentMethod || "Cash",
      dateStr: order.date,
      timeStr: order.time,
      restaurantName: effectiveSettings.restaurantName || "OVENISTO",
      restaurantAddress: effectiveSettings.address,
      restaurantPhone: effectiveSettings.phone,
      currency: effectiveSettings.currency || "Rs.",
    });
    setShowOrderPlacedModal(true);
  };

  const handlePickupCollected = (order: PickupPaymentOrder, paymentMethod: string) => {
    setPayingPickup(null);
    loadApiOrders();
    setSlipDirectMode("bill");
    // `order` is the full normalized POS row (type/date/time/etc. ride along); the bill names the
    // cashier who took the money, not the manager who approved the order online.
    handleOpenOrderSlip({ ...order, paymentMethod, staff: user?.name ?? "" });
  };

  const pickupCountBadge = pickupOrders.length > 0 ? (
    <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center">
      {pickupOrders.length}
    </span>
  ) : null;

  if (user?.role === "Super Admin") {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-6 space-y-3">
        <AlertTriangle className="h-10 w-10 text-destructive animate-bounce" />
        <h3 className="text-lg font-bold">Access Denied</h3>
        <p className="text-sm text-muted-foreground max-w-sm">
          Super Admin accounts do not operate the POS — this is a branch-level action.
        </p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-background flex overflow-hidden print:static print:z-auto print:block">
      {/* LEFT: Running Orders / Website Pickups / Drafts — hidden on <xl, toggle via button */}
      {showLeftSidebar && (
        <div className="fixed inset-0 z-40 bg-black/40 xl:hidden" onClick={() => setShowLeftSidebar(false)} />
      )}
      <div className={cn(
        "bg-card border-r border-border/60 flex flex-col shrink-0 print:hidden z-50 transition-all duration-200",
        "w-56 lg:w-60",
        "xl:relative xl:translate-x-0",
        showLeftSidebar ? "fixed inset-y-0 left-0 top-0 translate-x-0 shadow-2xl" : "hidden xl:flex"
      )}>
        {/* Brand & Back Navigation Header */}
        <div className="h-12 lg:h-13 bg-card px-2.5 sm:px-3 border-b border-border/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 shrink-0">
            {/* With no register open there is nothing to close: the arrow just leaves. */}
            <Button aria-label="Exit POS" variant="ghost" size="icon" className="h-8 w-8 rounded-full hover:bg-primary/10 shrink-0" onClick={() => activeShift ? setShowRegisterClose(true) : navigate(exitPath)}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-1.5">
              <div className="h-7 w-7 rounded-xl gradient-primary flex items-center justify-center shadow-md shrink-0">
                <Flame className="h-4 w-4 text-primary-foreground" />
              </div>
              <div>
                <span className="font-bold text-foreground text-sm tracking-tight">Ovenisto</span>
                <span className="text-primary font-semibold text-sm ml-0.5">POS</span>
              </div>
            </div>
          </div>
          <Button aria-label="Close" variant="ghost" size="icon" className="h-8 w-8 rounded-lg xl:hidden" onClick={() => setShowLeftSidebar(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Tabs */}
        <div className="p-2.5 border-b border-border/60">
          <Tabs value={sidebarTab} onValueChange={(v) => setSidebarTab(v as "running" | "pickups" | "drafts")}>
            <TabsList className="w-full h-8 bg-muted/60 rounded-lg">
              <TabsTrigger value="running" className="text-[11px] px-1 flex-1 rounded-md data-[state=active]:shadow-sm">Running ({runningOrders.length})</TabsTrigger>
              <TabsTrigger value="pickups" className="text-[11px] px-1 flex-1 rounded-md data-[state=active]:shadow-sm">Pickups ({pickupOrders.length})</TabsTrigger>
              <TabsTrigger value="drafts" className="text-[11px] px-1 flex-1 rounded-md data-[state=active]:shadow-sm">Drafts ({drafts.length})</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {sidebarTab === "drafts" ? (
              drafts.length === 0 ? (
                <div className="text-center py-8">
                  <FileText className="h-8 w-8 mx-auto text-muted-foreground/30 mb-2" />
                  <p className="text-xs text-muted-foreground">No drafts saved</p>
                </div>
              ) : (
                drafts.map((d) => (
                  <Card key={d.id} onClick={() => loadDraft(d)} className="p-3 cursor-pointer hover:shadow-md transition-all text-xs border border-border/60 rounded-2xl hover:border-border hover:bg-card/80 space-y-1.5 group">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-foreground text-xs">{d.id.slice(0, 14)}</span>
                      <Badge variant="outline" className="text-[10px] font-semibold px-2 py-0.5 rounded-full border-border/60">{d.orderType}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                      <span>{d.customer || "Walk-in"}</span>
                      <span className="font-mono font-semibold text-foreground">{d.items.length} items</span>
                    </div>
                  </Card>
                ))
              )
            ) : sidebarTab === "pickups" ? (
              pickupOrders.length === 0 ? (
                <div className="text-center py-8">
                  <ShoppingBag className="h-8 w-8 mx-auto text-muted-foreground/30 mb-2" />
                  <p className="text-xs text-muted-foreground">No website pickups to collect</p>
                </div>
              ) : (
                pickupOrders.map((o) => {
                  const stage = (o.status === "ready" || o.status === "preparing" ? o.status : "pending") as "pending" | "preparing" | "ready";
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setPayingPickup(o)}
                      className="w-full text-left p-2.5 rounded-2xl border border-border/60 bg-muted/20 hover:bg-muted/40 hover:border-border/90 transition-all duration-200 text-xs space-y-2 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-bold text-xs tracking-tight text-foreground">#{o.orderNumber}</span>
                        <span className={cn("text-[9px] px-1.5 py-0.5 rounded-full capitalize font-bold", statusTone(stage).badge)}>{stage}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="truncate font-medium text-foreground">{o.customer || "Walk-in"}</span>
                        {o.phone && <span className="font-mono text-muted-foreground shrink-0">{o.phone}</span>}
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-border/40 text-[10px]">
                        <span className="font-mono font-bold text-foreground">Rs. {Number(o.total || 0).toLocaleString()}</span>
                        <span className="flex items-center gap-1 font-semibold text-primary">
                          <Banknote className="h-3 w-3" /> Collect
                        </span>
                      </div>
                    </button>
                  );
                })
              )
            ) : (
              runningOrders.length === 0 ? (
                <div className="text-center py-8">
                  <RotateCcw className="h-8 w-8 mx-auto text-muted-foreground/30 mb-2" />
                  <p className="text-xs text-muted-foreground">No running orders</p>
                </div>
              ) : (
              runningOrders.map((o) => (
                <div
                  key={o.id}
                  onClick={() => loadRunningOrder(o.id)}
                  className={cn(
                    "p-2.5 rounded-2xl border transition-all duration-200 cursor-pointer text-xs space-y-2 group shadow-2xs relative",
                    selectedRunningOrder === o.id
                      ? "bg-primary/10 border-primary/80 shadow-sm ring-1 ring-primary/30"
                      : "bg-muted/20 hover:bg-muted/40 border-border/60 hover:border-border/90"
                  )}
                >
                  {/* Top Line: Order Number, Status Badge & Print Icon */}
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-xs tracking-tight text-foreground group-hover:text-primary transition-colors">
                      #{o.orderNumber}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={cn(
                          "text-[9px] px-1.5 py-0.5 rounded-full capitalize font-bold flex items-center gap-1",
                          statusTone(o.status === "preparing" || o.status === "ready" ? o.status : "pending").badge
                        )}
                      >
                        {o.status === "preparing" ? (
                          <Flame className="h-2.5 w-2.5" />
                        ) : o.status === "ready" ? (
                          <CheckCircle2 className="h-2.5 w-2.5" />
                        ) : (
                          <Clock className="h-2.5 w-2.5" />
                        )}
                        {o.status}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors p-0"
                        title="Print Slip (KOT / Bill)"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenOrderSlip(o);
                        }}
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Middle Line: Order Type & Customer Name */}
                  <div className="flex items-center justify-between text-[11px] gap-1">
                    <Badge
                      variant="outline"
                      className="text-[9px] font-semibold px-1.5 py-0 rounded-md border-border/60 bg-background/60 text-foreground/90 shrink-0"
                    >
                      {o.type === "Dine In" && o.tableNumber
                        ? `Table #${o.tableNumber}`
                        : o.type}
                    </Badge>
                    <span className="truncate max-w-[100px] text-muted-foreground font-medium text-[11px] text-right">
                      {o.customer || "Walk-in"}
                    </span>
                  </div>

                  {/* Bottom Line: Total amount & Timestamp */}
                  <div className="flex items-center justify-between pt-1 border-t border-border/40 text-[10px]">
                    <span className="font-mono font-bold text-foreground">
                      Rs. {Number(o.total || 0).toLocaleString()}
                    </span>
                    <span className="font-mono text-muted-foreground/80 flex items-center gap-1">
                      <Clock className="h-2.5 w-2.5 opacity-60" />
                      {o.time}
                    </span>
                  </div>
                </div>
              ))
              )
            )}
          </div>
        </div>

        {/* CENTER: Current Order — full width on mobile when cart view active, fixed width on xl+ */}
        <div className={cn(
          "shrink-0 flex flex-col min-w-0 bg-background border-r border-border/60 print:w-full",
          "w-full xl:w-[380px] 2xl:w-[420px]",
          mobileView === "cart" ? "flex" : "hidden xl:flex"
        )}>
          {/* Mobile Cart Header (xl:hidden) */}
          <div className="px-2.5 py-2 border-b border-border/60 bg-card/70 flex items-center justify-between xl:hidden shrink-0">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-8 w-8 rounded-lg relative" onClick={() => setShowLeftSidebar(!showLeftSidebar)}>
                <ClipboardList className="h-3.5 w-3.5" />
                {pickupCountBadge}
              </Button>
              <span className="font-bold text-xs">Current Order</span>
            </div>
            <Button variant="default" size="sm" className="h-7 text-xs rounded-lg px-2.5 gradient-primary" onClick={() => setMobileView("menu")}>
              <Search className="h-3.5 w-3.5 mr-1" />Back to Menu
            </Button>
          </div>

          {/* Customer + Waiter — single row */}
          <div className="px-2 sm:px-3 py-2 border-b border-border/60 bg-card/30 print:hidden min-h-[48px] lg:min-h-[52px] flex flex-col justify-center shrink-0">
            <div className="flex items-center gap-1.5">
              <Select value={selectedCustomer || "walk-in"} onValueChange={handleCustomerSelect}>
                <SelectTrigger className="flex-1 h-8 text-xs rounded-lg">
                  <User className="h-3 w-3 mr-1 shrink-0 text-primary" />
                  <SelectValue placeholder="Walk-in Customer" />
                </SelectTrigger>
                <SelectContent>
                  <div className="p-2">
                    <Input placeholder="Search customers..." value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} className="h-7 text-xs mb-2" />
                  </div>
                  <SelectItem value="walk-in">Walk-in</SelectItem>
                  {filteredCustomers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <div className="flex items-center gap-2">
                        <span>{c.name} — {c.phone}</span>
                        {(c as any).customerType === "corporate" && <span className="text-[9px] bg-info/20 text-info px-1.5 py-0.5 rounded-full font-semibold">Corp</span>}
                        {(c as any).customerType === "vip" && <span className="text-[9px] bg-warning/20 text-warning px-1.5 py-0.5 rounded-full font-semibold">VIP</span>}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button aria-label="Add" variant="outline" size="icon" className="h-8 w-8 shrink-0 rounded-lg" onClick={() => setShowCustomerAdd(true)}><Plus className="h-3 w-3" /></Button>
              {selectedCustomer && (
                <Button variant="outline" size="icon" className="h-8 w-8 shrink-0 rounded-lg" onClick={() => setShowCustomerHistory(true)}><History className="h-3 w-3" /></Button>
              )}
              <Separator orientation="vertical" className="h-6 mx-0.5" />
              <Select value={selectedStaff} onValueChange={setSelectedStaff}>
                <SelectTrigger className="w-28 sm:w-32 h-8 text-xs rounded-lg shrink-0">
                  <UtensilsCrossed className="h-3 w-3 mr-1 shrink-0 text-muted-foreground" />
                  <SelectValue placeholder="Waiter" />
                </SelectTrigger>
                <SelectContent>
                  {activeStaff.map((s) => (
                    <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedCustomerData && (
              <div className="flex items-center gap-1.5 mt-1 text-[10px]">
                <span className="text-muted-foreground truncate">{selectedCustomerData.phone} — {selectedCustomerData.address}</span>
                {(selectedCustomerData as any).customerType === "corporate" && (
                  <Badge variant="secondary" className="text-[9px] bg-info/10 text-info gap-0.5 shrink-0"><Building2 className="h-2.5 w-2.5" />Corp</Badge>
                )}
                {(selectedCustomerData as any).customerType === "vip" && (
                  <Badge variant="secondary" className="text-[9px] bg-warning/10 text-warning gap-0.5 shrink-0"><Crown className="h-2.5 w-2.5" />VIP</Badge>
                )}
              </div>
            )}
          </div>

          {/* ── Row 1: Order Type Segmented Control ── */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-muted/10 print:hidden">
            {/* Segmented pill group — fills full width */}
            <div className="flex items-center bg-muted/50 border border-border/60 rounded-xl p-0.5 gap-0.5 flex-1">
              {(["Dine In", "Take Away", "Delivery"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => handleOrderTypeChange(t)}
                  className={cn(
                    "inline-flex items-center justify-center gap-1.5 h-10 flex-1 rounded-[10px] text-xs font-semibold transition-all select-none",
                    orderType === t
                      ? "gradient-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {t === "Dine In" && <UtensilsCrossed className="h-3.5 w-3.5 shrink-0" />}
                  {t === "Take Away" && <ShoppingBag className="h-3.5 w-3.5 shrink-0" />}
                  {t === "Delivery" && <Truck className="h-3.5 w-3.5 shrink-0" />}
                  {t}
                </button>
              ))}
            </div>

            {loadedOrderId && (
              <Badge variant="secondary" className="text-[10px] bg-info/10 text-info shrink-0">
                Editing: {allOrdersData.find((o) => o.id === loadedOrderId)?.orderNumber}
              </Badge>
            )}
          </div>

          {/* ── Row 2: Dine In — Table + Pax ── */}
          {orderType === "Dine In" && (
            <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-muted/10 print:hidden">
              <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <Select
                value={tableNumber ? String(tableNumber) : ""}
                onValueChange={(v) => {
                  const num = Number(v);
                  setTableNumber(num);
                  const tObj = backendTables.find(t => Number(t.number) === num);
                  if (tObj) setDineInGuests(tObj.capacity || 2);
                }}
              >
                <SelectTrigger className={cn(
                  "h-8 text-xs rounded-lg flex-1",
                  tableNumber ? "border-primary/60 text-primary font-semibold" : "border-border/60"
                )}>
                  <SelectValue placeholder="Select Table" />
                </SelectTrigger>
                <SelectContent>
                  {backendTables.length > 0
                    ? backendTables.map((t) => (
                        <SelectItem key={t.id} value={String(Number(t.number))} disabled={t.status === "occupied" || t.status === "bill-requested"}>
                          <span className="inline-flex items-center gap-1.5">
                            {t.status === "available" && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />}
                            {t.status === "occupied" && <Users className="h-3.5 w-3.5 shrink-0 text-destructive" />}
                            {t.status === "bill-requested" && <Receipt className="h-3.5 w-3.5 shrink-0 text-info" />}
                            {t.status === "reserved" && <Clock className="h-3.5 w-3.5 shrink-0 text-warning" />}
                            {t.status === "maintenance" && <Wrench className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                            <span>
                              Table {t.number}
                              {t.floor ? ` · ${t.floor}` : ""}
                              {t.status && ` · ${t.status === 'bill-requested' ? 'Bill Req' : t.status.charAt(0).toUpperCase() + t.status.slice(1)}`}
                            </span>
                          </span>
                        </SelectItem>
                      ))
                    : Array.from({ length: 12 }, (_, i) => i + 1).map((t) => (
                        <SelectItem key={t} value={String(t)}>Table {t}</SelectItem>
                      ))
                  }
                </SelectContent>
              </Select>

              {/* Pax / Guests — stepper */}
              <div className="flex items-center gap-1 bg-muted/40 border border-border/60 rounded-lg h-8 shrink-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDineInGuests(Math.max(1, dineInGuests - 1))}
                  className="flex items-center justify-center h-full w-7 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors border-r border-border/40 text-base font-bold select-none"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <div className="flex items-center gap-1 px-2">
                  <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-xs font-bold tabular-nums w-4 text-center">{dineInGuests}</span>
                  <span className="text-[10px] text-muted-foreground font-semibold">Pax</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDineInGuests(Math.min(50, dineInGuests + 1))}
                  className="flex items-center justify-center h-full w-7 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors border-l border-border/40 text-base font-bold select-none"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* ── Row 2: Delivery — Address, Phone, Rider ── */}
          {orderType === "Delivery" && (
            <div className="px-3 py-2 border-b border-border/50 bg-muted/10 space-y-1.5 print:hidden">
              {/* Address */}
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <Input
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Delivery address *"
                  className={cn("h-8 text-xs", !deliveryAddress.trim() && "border-warning/40 focus:border-warning")}
                />
              </div>
              {/* Phone + Rider */}
              <div className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <Input
                  value={deliveryPhone}
                  maxLength={12}
                  onChange={(e) => setDeliveryPhone(formatPakistaniPhone(e.target.value))}
                  placeholder="Phone *"
                  className={cn("h-8 text-xs flex-1 font-mono", !((selectedCustomerData as any)?.phone || deliveryPhone.trim()) && "border-warning/40 focus:border-warning")}
                />
                <Select value={selectedRiderId || "none"} onValueChange={val => {
                  if (val === "none") { setSelectedRiderId(""); setRider("Unassigned"); return; }
                  const r = apiRiders.find(r => r.id === val);
                  if (r) { setSelectedRiderId(r.id); setRider(r.name); }
                }}>
                  <SelectTrigger className="w-36 h-8 text-xs shrink-0">
                    <SelectValue placeholder="Assign Rider" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Assign Rider</SelectItem>
                    {apiRiders.map((r) => (
                      <SelectItem key={r.id} value={r.id}>{r.name}{r.phone ? ` — ${r.phone}` : ""}</SelectItem>
                    ))}
                    {apiRiders.length === 0 && <SelectItem value="no-riders" disabled>No available riders</SelectItem>}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Cart Items */}
          <div className="flex-1 overflow-y-auto p-2 sm:p-2.5">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-12 text-center text-muted-foreground select-none">
                <div className="h-16 w-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-3 shadow-inner text-primary/60">
                  <ShoppingCart className="h-8 w-8" />
                </div>
                <p className="text-xs font-bold text-foreground">Your cart is empty</p>
                <p className="text-[11px] text-muted-foreground mt-1 max-w-[200px] leading-relaxed">
                  Select items or combo deals from the menu to build the order
                </p>
              </div>
            ) : (
              <div className="space-y-2 pb-1">
                {cartDisplayRows.map((row) => {
                  if (row.kind === "deal") {
                    const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
                    const discount = row.items.reduce((s, i) => s + i.discount, 0);
                    const netTotal = gross - discount;

                    return (
                      <div
                        key={row.dealLineId}
                        className="rounded-xl border border-primary/25 bg-primary/[0.04] p-2.5 sm:p-3 space-y-2 hover:border-primary/40 transition-all shadow-2xs group relative"
                      >
                        {/* Header: Deal Badge + Deal Name + Price + Delete */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider gap-1 shrink-0"
                              >
                                <Gift className="h-2.5 w-2.5" /> Deal
                              </Badge>
                              {discount > 0 && (
                                <span className="text-[10px] font-bold text-success bg-success/10 px-1.5 py-0 rounded border border-success/20">
                                  Save Rs. {discount.toLocaleString()}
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
                                Rs. {netTotal.toLocaleString()}
                              </span>
                              {gross > netTotal && (
                                <span className="block text-[10px] text-muted-foreground line-through font-mono">
                                  Rs. {gross.toLocaleString()}
                                </span>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeDealGroup(row.dealLineId)}
                              className="h-10 w-10 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors print:hidden"
                              title="Remove Deal"
                            >
                              <X className="h-4 w-4" />
                            </Button>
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
                  const lineNet = lineGross - item.discount;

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
                          {item.notes && (
                            <div className="inline-flex items-center gap-1 text-[10px] text-warning bg-warning/10 px-1.5 py-0.5 rounded border border-warning/20 font-medium italic mt-0.5">
                              <StickyNote className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate max-w-[170px]">{item.notes}</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="text-right">
                            <span className="font-bold text-xs text-foreground font-mono">
                              Rs. {lineNet.toLocaleString()}
                            </span>
                            {item.discount > 0 && (
                              <span className="block text-[10px] text-destructive font-mono">
                                -Rs. {item.discount.toLocaleString()}
                              </span>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeItem(item.id)}
                            className="h-10 w-10 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors print:hidden"
                            title="Remove Item"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      {/* Bottom Controls Bar: Qty Stepper, Unit Price, Notes & Discount. A free reward is always one, at Rs. 0. */}
                      {!item.rewardId && <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/40 text-xs">
                        {/* Quantity Stepper */}
                        <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border/50 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-md hover:bg-background shadow-xs text-foreground"
                            onClick={() => updateQty(item.id, -1)}
                            title="Decrease quantity"
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span className="w-8 text-center font-bold text-sm text-foreground font-mono">
                            {item.qty}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-md hover:bg-background shadow-xs text-foreground"
                            onClick={() => updateQty(item.id, 1)}
                            title="Increase quantity"
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>

                        {/* Unit price & Note trigger */}
                        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0">
                          <span className="font-mono whitespace-nowrap">Rs.{item.price} ea</span>
                          <button
                            onClick={() => {
                              setEditingNotesId(item.id);
                              setTempNotes(item.notes || "");
                            }}
                            className="text-[10px] text-muted-foreground hover:text-primary flex items-center gap-0.5 font-medium transition-colors whitespace-nowrap"
                          >
                            <StickyNote className="h-2.5 w-2.5" />
                            {item.notes ? "Edit" : "+ Note"}
                          </button>
                        </div>

                        {/* Item discount input */}
                        <div className="flex items-center gap-1 shrink-0 print:hidden">
                          <span className="text-[10px] text-muted-foreground font-medium">Disc:</span>
                          <Input
                            type="number"
                            value={item.discount || ""}
                            onChange={(e) => updateItemDiscount(item.id, Number(e.target.value))}
                            className="h-6 w-12 text-[11px] text-center rounded-md bg-background border-border/60 p-0 font-mono"
                            placeholder="0"
                          />
                        </div>
                      </div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Totals & Actions */}
          <div className="border-t-2 border-primary/15 bg-card p-3 space-y-2.5 print:hidden shadow-[0_-6px_24px_-8px_hsl(var(--primary)/0.12)]">
            {/* Subtotal/Tax breakdown — without this, a deal priced at Rs.
                1,573 landing on a Rs. 1,825 total (tax added) looks like a
                pricing bug instead of what it is. */}
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Subtotal</span>
              <span className="font-mono">Rs. {itemsSubtotal.toLocaleString()}</span>
            </div>
            {orderDiscount > 0 && (
              <div className="flex justify-between text-xs text-destructive">
                <span>Discount</span>
                <span className="font-mono">-Rs. {orderDiscount.toLocaleString()}</span>
              </div>
            )}
            {dealDiscount > 0 && dealPreview && (
              <div className="flex justify-between text-xs text-success font-medium">
                <span className="flex items-center gap-1 min-w-0">
                  <Tag className="h-3 w-3 shrink-0" />
                  <span className="truncate">{dealPreview.code ? `${dealPreview.dealName} (${dealPreview.code})` : dealPreview.dealName}</span>
                </span>
                <span className="font-mono shrink-0">-Rs. {dealDiscount.toLocaleString()}</span>
              </div>
            )}
            {dealPreviewUnavailableOffline && (
              <div className="text-[11px] text-muted-foreground italic">
                Promo/Min-Spend discount unavailable offline
              </div>
            )}
            {pointsDiscount > 0 && (
              <div className="flex justify-between text-xs text-success font-medium">
                <span className="flex items-center gap-1 min-w-0"><Coins className="h-3 w-3 shrink-0" />{usedPoints.toLocaleString()} points</span>
                <span className="font-mono shrink-0">-Rs. {pointsDiscount.toLocaleString()}</span>
              </div>
            )}
            {loyalty?.enabled && selectedCustomer && !loadedOrderId && (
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
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label="Use 100 fewer points" disabled={usedPoints <= 0} onClick={() => setRedeemPoints(Math.max(0, usedPoints - 100))}><Minus className="h-3.5 w-3.5" /></Button>
                    <span className="min-w-0 flex-1 text-center font-medium">{usedPoints > 0 ? `Using ${usedPoints.toLocaleString()} (-Rs. ${pointsDiscount.toLocaleString()})` : "Use points"}</span>
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label="Use 100 more points" disabled={usedPoints >= maxPoints} onClick={() => setRedeemPoints(Math.min(maxPoints, usedPoints + 100))}><Plus className="h-3.5 w-3.5" /></Button>
                    <Button type="button" variant="outline" size="sm" className="h-8" disabled={usedPoints >= maxPoints} onClick={() => setRedeemPoints(maxPoints)}>Max</Button>
                  </div>
                ) : (
                  <p className="text-muted-foreground">{loyalty.nextTier ? `${loyalty.nextTier.pointsToGo.toLocaleString()} more points to ${loyalty.nextTier.name}. ` : ""}Points can be used from {loyalty.minRedeemPoints}.</p>
                )}
                {!rewardLine && !hasOtherDiscount && itemsSubtotal > 0 && isOnline() && (loyalty.rewards ?? []).some((r) => r.points <= loyalty.availablePoints) && (
                  <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-1.5">
                    {loyalty.rewards.filter((r) => r.points <= loyalty.availablePoints).map((r) => (
                      <Button key={r.id} type="button" variant="outline" size="sm" className="h-8 max-w-full gap-1 text-xs transition-transform duration-150 motion-safe:active:scale-95 motion-safe:animate-in motion-safe:fade-in" onClick={() => addReward(r)}>
                        <Gift className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate">Free {r.name}</span><span className="shrink-0 text-muted-foreground">{r.points.toLocaleString()}</span>
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Tax</span>
              <span className="font-mono">Rs. {tax.toLocaleString()}</span>
            </div>
            <div className="flex justify-between items-baseline pt-1 border-t border-border/60">
              <div className="flex items-baseline gap-1.5">
                <span className="text-sm font-semibold text-muted-foreground">Total</span>
                <span className="text-xs text-muted-foreground font-medium">({cart.reduce((s, c) => s + c.qty, 0)} items)</span>
              </div>
              <span className="text-xl sm:text-2xl font-semibold text-primary tracking-tight">Rs. {total.toLocaleString()}</span>
            </div>

            {/* Advance Payment Banner — shown when a future order is loaded */}
            {loadedAdvancePayment > 0 && (
              <div className="bg-success/10 border border-success/30 rounded-xl p-2.5 space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground font-medium">Advance ({loadedAdvanceMethod}):</span>
                  <span className="font-bold text-success text-sm">- Rs. {loadedAdvancePayment.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold">Remaining</span>
                  <span className="text-sm font-bold text-primary">Rs. {Math.max(0, total - loadedAdvancePayment).toLocaleString()}</span>
                </div>
              </div>
            )}

            <div className="space-y-2 pt-0.5">
              {/* Secondary Actions Row */}
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  variant="outline"
                  className="text-destructive border-destructive/30 text-[10px] h-8 rounded-lg hover:bg-destructive/10 font-semibold"
                  onClick={handleClearCart}
                  disabled={cart.length === 0 && !loadedOrderId}
                  title={loadedOrderId ? "Stop editing this order" : "Empty the cart"}
                ><Trash2 className="h-3 w-3 mr-1" />Clear</Button>
                <Button
                  variant="outline"
                  className="text-warning border-warning/30 text-[10px] h-8 rounded-lg hover:bg-warning/10 font-semibold"
                  onClick={saveDraft}
                  disabled={cart.length === 0 || !!loadedOrderId}
                  title={loadedOrderId ? "Already-placed orders can't be drafted — use Update Order" : "Park this cart as a draft"}
                ><FileText className="h-3 w-3 mr-1" />Draft</Button>
                <Button
                  variant="outline"
                  className="text-info border-info/30 text-[10px] h-8 rounded-lg hover:bg-info/10 font-semibold"
                  onClick={() => setShowQuotation(true)}
                  disabled={cart.length === 0}
                ><FileText className="h-3 w-3 mr-1" />Quote</Button>
              </div>
              {/* Primary Order Button Row */}
              <Button
                className="w-full gradient-primary text-primary-foreground text-sm h-10 font-semibold rounded-xl shadow-lg hover:shadow-xl transition-all duration-200"
                onClick={handlePlaceOrder}
                disabled={!canSubmitOrder || isSubmitting}
                title={
                  cart.length === 0
                    ? "Add items to the cart first"
                    : loadedOrderId && !hasUnsavedOrderChanges
                      ? "Nothing has changed on this order yet"
                      : undefined
                }
              >
                {loadedOrderId ? (hasUnsavedOrderChanges ? "Update Order" : "No Changes") : "Place Order"}
              </Button>
            </div>
          </div>
        </div>

        {/* RIGHT: Menu Grid — full width on mobile when menu view active, flex-1 on desktop */}
        <div className={cn(
          "bg-card flex flex-col min-w-0 print:hidden",
          "flex-1",
          mobileView === "menu" ? "flex" : "hidden xl:flex"
        )}>
          {/* TOP TOOLBAR */}
          <div className="h-12 border-b border-border/50 bg-muted/20 flex items-center px-2 sm:px-3 gap-1 sm:gap-1.5 shrink-0 overflow-x-auto scrollbar-none">

            {/* App menu: other pages and Logout. Leaving POS drops an unsent cart, so that is settled first. */}
            <Button
              variant="ghost" size="icon" aria-label="Open menu" title="Menu"
              className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground motion-safe:transition-transform motion-safe:active:scale-95"
              onClick={() => cart.length > 0 ? toast.warning("Place, draft or clear the current order first") : setNavOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </Button>

            {/* Mobile: sidebar + cart toggles (hidden on xl) */}
            <div className="flex items-center gap-1 sm:gap-1.5 xl:hidden sm:mr-1">
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground relative" onClick={() => setShowLeftSidebar(!showLeftSidebar)}>
                <ClipboardList className="h-4 w-4" />
                {pickupCountBadge}
              </Button>
              <Button variant="ghost" size="sm" className="h-8 text-xs rounded-lg px-2 relative text-muted-foreground hover:text-foreground gap-1.5" onClick={() => { toast.dismiss(); /* "added" messages would cover Place Order */ setMobileView("cart"); }}>
                <ShoppingCart className="h-3.5 w-3.5" />
                <span>Cart</span>
                {cart.length > 0 && <Badge className="h-4 min-w-[16px] px-1 text-[9px] font-bold gradient-primary text-primary-foreground rounded-full">{cart.length}</Badge>}
              </Button>
              <div className="h-5 w-px bg-border/60 mx-0.5" />
            </div>

            {/* Utility Buttons — all same anatomy */}
            <div className="flex items-center gap-1.5 flex-1">

              {/* 1 · Order Status */}
              <button
                onClick={() => setShowOrderStatus(true)}
                aria-label="Order Status"
                className="group inline-flex items-center gap-1.5 h-8 px-2 sm:px-3 rounded-lg border border-border/60 bg-card/80 hover:bg-card hover:border-primary/40 transition-all text-xs font-medium text-foreground/80 hover:text-foreground shrink-0 select-none"
              >
                <Monitor className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="hidden sm:inline">Order Status</span>
                {activeOrdersCount > 0 && (
                  <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full text-[10px] font-bold gradient-primary text-primary-foreground leading-none">
                    {activeOrdersCount}
                  </span>
                )}
              </button>

              {/* 2 · Stock Alerts (conditional) */}
              {(ingredientAlerts.length > 0 || lowStockFoodItems.length > 0) && (
                <button
                  onClick={() => setShowLowStock(true)}
                  aria-label="Stock Alerts"
                  className={cn(
                    "group inline-flex items-center gap-1.5 h-8 px-2 sm:px-3 rounded-lg border bg-card/80 hover:bg-card transition-all text-xs font-medium text-foreground/80 hover:text-foreground shrink-0 select-none",
                    (foodOutOfStockCount + ingOutOfStockCount) > 0
                      ? "border-destructive/40 hover:border-destructive/60"
                      : "border-border/60 hover:border-warning/40"
                  )}
                >
                  <AlertTriangle className={cn("h-3.5 w-3.5 shrink-0", (foodOutOfStockCount + ingOutOfStockCount) > 0 ? "text-destructive animate-pulse" : "text-warning")} />
                  <span className="hidden sm:inline">Stock Alerts</span>
                  <span className={cn(
                    "inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full text-[10px] font-bold leading-none",
                    (foodOutOfStockCount + ingOutOfStockCount) > 0 ? "bg-destructive text-destructive-foreground" : "bg-warning text-warning-foreground"
                  )}>
                    {ingredientAlerts.length + lowStockFoodItems.length}
                  </span>
                </button>
              )}

              {/* 3 · Reservations */}
              <button
                onClick={() => setShowReservations(true)}
                aria-label="Reservations"
                className="group inline-flex items-center gap-1.5 h-8 px-2 sm:px-3 rounded-lg border border-border/60 bg-card/80 hover:bg-card hover:border-info/40 transition-all text-xs font-medium text-foreground/80 hover:text-foreground shrink-0 select-none"
              >
                <CalendarClock className="h-3.5 w-3.5 text-info shrink-0" />
                <span className="hidden sm:inline">Reservations</span>
                {todayReservations.length > 0 && (
                  <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full text-[10px] font-bold bg-info text-info-foreground leading-none">
                    {todayReservations.length}
                  </span>
                )}
              </button>

              {/* 4 · Cash Register */}
              <button
                onClick={() => activeShift ? setShowRegisterClose(true) : setShowRegisterOpen(true)}
                aria-label={activeShift ? "Cash Register" : "Open Register"}
                className="group inline-flex items-center gap-1.5 h-8 px-2 sm:px-3 rounded-lg border border-border/60 bg-card/80 hover:bg-card hover:border-success/40 transition-all text-xs font-medium text-foreground/80 hover:text-foreground shrink-0 select-none"
              >
                <DollarSign className="h-3.5 w-3.5 text-success shrink-0" />
                <span className="hidden md:inline">{activeShift ? "Cash Register" : "Open Register"}</span>
                <span className={cn("h-2 w-2 rounded-full shrink-0", activeShift ? "bg-success shadow-[0_0_6px_hsl(var(--success)/0.6)]" : "bg-border")} />
              </button>

              {/* 5 · My Collection (conditional) */}
              {(myActiveCash?.totalExpected ?? 0) > 0 && (
                <button
                  onClick={() => setShowCashHeldDialog(true)}
                  className="group inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-success/25 bg-success/10 hover:bg-success/15 hover:border-success/50 transition-all text-xs font-medium text-success shrink-0 select-none"
                >
                  <Wallet className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden 2xl:inline font-semibold">My Collection</span>
                  <span className="font-bold tabular-nums">
                    {effectiveSettings.currency} {myActiveCash!.totalExpected.toLocaleString()}
                  </span>
                </button>
              )}

            </div>
          </div>

          <div className="p-2 sm:p-3 border-b border-border/60">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search menu items..." className="pl-9 h-8 sm:h-9 text-xs rounded-lg bg-muted/40 border-transparent focus:border-primary/30 focus:bg-background transition-colors" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 border-b border-border/60 p-2 overflow-x-auto bg-muted/15 scrollbar-none">
            <button
              onClick={() => setActiveCategory("__deals__")}
              className={cn(
                "px-3 py-1.5 text-xs rounded-xl whitespace-nowrap font-medium transition-all flex items-center gap-1.5 shrink-0",
                activeCategory === "__deals__"
                  ? "gradient-primary text-primary-foreground shadow-md font-bold"
                  : "bg-card border border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50 hover:border-border"
              )}
            >
              <Gift className="h-3.5 w-3.5" />
              <span>Deals</span>
              <span className={cn(
                "text-[10px] px-1.5 py-0.2 rounded-full font-bold",
                activeCategory === "__deals__" ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
              )}>
                {sellableDeals.length}
              </span>
            </button>
            {["All", ...foodCategories.map((c) => c.name)].map((cat) => {
              const count = cat === "All"
                ? foodMenuItems.filter((i) => i.available).length
                : foodMenuItems.filter((i) => i.available && i.category === cat).length;
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    "px-3 py-1.5 text-xs rounded-xl whitespace-nowrap font-medium transition-all flex items-center gap-1.5 shrink-0",
                    activeCategory === cat
                      ? "gradient-primary text-primary-foreground shadow-md font-bold"
                      : "bg-card border border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50 hover:border-border"
                  )}
                >
                  <span>{cat}</span>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.2 rounded-full font-bold",
                    activeCategory === cat ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                  )}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          {mealChips.length > 0 && activeCategory !== "__deals__" && (
            <div className="flex items-center gap-1.5 border-b border-border/60 px-2 py-1.5 overflow-x-auto scrollbar-none" role="group" aria-label="Meal times">
              <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              {[{ id: null as string | null, name: "All meals", hours: null as { open: string; close: string } | null }, ...mealChips].map((m) => (
                <button
                  key={m.id ?? "all"}
                  onClick={() => setActiveMeal(m.id)}
                  aria-pressed={activeMeal === m.id}
                  className={cn(
                    "px-2.5 py-1 text-[11px] rounded-lg whitespace-nowrap font-medium transition-all shrink-0 border",
                    activeMeal === m.id ? "bg-foreground text-background border-foreground font-bold" : "bg-card border-border/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {m.name}
                  {m.hours && <span className="ml-1 font-normal opacity-75">{formatMealHours(m.hours)}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="flex-1 overflow-y-auto p-2.5 sm:p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4 gap-3 auto-rows-max">
            {activeCategory === "__deals__" ? (
              sellableDeals.length === 0 ? (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <Gift className="h-8 w-8 mx-auto opacity-20 mb-2" />
                  <p className="text-sm">No deals are currently running</p>
                </div>
              ) : (
                sellableDeals.map((deal) => {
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
                        "bg-card rounded-2xl border border-border/70 overflow-hidden hover:shadow-xl hover:border-primary/40 transition-all duration-200 text-left group relative flex flex-col justify-between hover:-translate-y-0.5 min-h-[290px]",
                        outOfStock && "opacity-60 hover:shadow-none hover:border-border/70 hover:translate-y-0 cursor-not-allowed"
                      )}
                    >
                      {/* Cover image / gradient placeholder, mirroring DealForm's Live POS Card Preview */}
                      <div className="aspect-[16/9] w-full relative overflow-hidden border-b border-border/40 bg-muted/40">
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
                            <Badge variant="destructive" className="text-[10px] font-bold shadow-xs">Out of Stock</Badge>
                          </div>
                        )}
                      </div>

                      <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between">
                        <div className="space-y-1">
                          <p className="font-bold text-xs sm:text-sm text-foreground group-hover:text-primary transition-colors line-clamp-1">{deal.name}</p>
                          {deal.description && (
                            <p className="text-[10px] text-muted-foreground line-clamp-1">{deal.description}</p>
                          )}

                          {/* Included items / structure inset box */}
                          {pricing.lines.length > 0 && (
                            <div className="bg-muted/50 border border-border/70 rounded-lg px-2 py-1.5 space-y-0.5 max-h-24 overflow-y-auto scrollbar-none">
                              {pricing.lines.map((line, i) => (
                                <p key={i} className="text-[10px] text-foreground/95 font-medium truncate">• {line}</p>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Pricing & savings footer */}
                        <div className="mt-auto pt-2 border-t border-border/40 flex items-end justify-between gap-1.5">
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
                })
              )
            ) : filteredMenu.length === 0 ? (
              <div className="col-span-full text-center py-12 text-muted-foreground">
                <Search className="h-8 w-8 mx-auto opacity-20 mb-2" />
                <p className="text-sm">No items found</p>
              </div>
            ) : (
              filteredMenu.map((item) => {
                const variantsCount = (item as any).variants?.length || 0;
                const variantIds = ((item as any).variants || []).map((v: any) => v.id);
                const outOfStock = isFullyOutOfStock((item as any).recipes || [], variantIds, ingredientStockMap, productionStockMap);
                const mealLabel = servingLabel(item.mealTypeIds, mealTimes);
                const notServed = !isServedAt(item.mealTypeIds, mealTimes, pktMinuteNow());
                return (
                <React.Fragment key={item.id}>
                  <button
                    disabled={outOfStock || notServed}
                    onClick={() => addToCart(item)}
                    className={cn(
                      "bg-card rounded-2xl border border-border/70 p-2 hover:shadow-xl hover:border-primary/40 transition-all duration-200 text-left group relative flex flex-col justify-between hover:-translate-y-0.5",
                      expandedItemId === item.id && "ring-2 ring-primary border-primary bg-primary/5 shadow-md",
                      (outOfStock || notServed) && "opacity-60 hover:shadow-none hover:border-border/70 hover:translate-y-0 cursor-not-allowed"
                    )}
                  >
                    <div className="aspect-[4/3] rounded-xl overflow-hidden mb-2 relative border border-border/40 w-full bg-muted/40">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className={cn("w-full h-full object-cover group-hover:scale-105 transition-transform duration-300", (outOfStock || notServed) && "grayscale")} />
                      ) : (
                        <div className="w-full h-full bg-muted/40 flex flex-col items-center justify-center relative overflow-hidden group-hover:from-card group-hover:to-primary/20 transition-colors">
                          <Utensils className="h-9 w-9 text-primary/20 group-hover:text-primary/35 group-hover:scale-110 transition-all duration-300" />
                          <span className="absolute bottom-1.5 right-1.5 text-[11px] font-semibold tracking-wider bg-background/80 text-primary px-2 py-0.5 rounded-md border border-primary/20 backdrop-blur-xs shadow-xs">
                            {item.name.charAt(0)}
                          </span>
                        </div>
                      )}
                      {!item.available ? (
                        <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex items-center justify-center">
                          <Badge variant="destructive" className="text-[10px] font-bold shadow-xs">Unavailable</Badge>
                        </div>
                      ) : notServed ? (
                        <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex flex-col items-center justify-center gap-1 px-1 text-center">
                          <Badge variant="destructive" className="text-[10px] font-bold shadow-xs">Not available</Badge>
                          <span className="text-[9px] font-medium text-muted-foreground leading-tight">{mealLabel}</span>
                        </div>
                      ) : outOfStock ? (
                        <div className="absolute inset-0 bg-background/85 backdrop-blur-xs flex items-center justify-center">
                          <Badge variant="destructive" className="text-[10px] font-bold shadow-xs">Out of Stock</Badge>
                        </div>
                      ) : null}
                      {variantsCount > 0 && !outOfStock && (
                        <div className="absolute top-1.5 right-1.5">
                          <Badge variant="secondary" className="text-[9px] px-1.5 py-0 bg-background/80 backdrop-blur-xs text-foreground font-semibold border border-border/60 shadow-2xs">
                            {variantsCount} Sizes
                          </Badge>
                        </div>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-foreground truncate group-hover:text-primary transition-colors">{item.name}</p>
                      <div className="flex items-center justify-between mt-1">
                        <p className="text-xs text-primary font-semibold">{effectiveSettings.currency} {resolvePrice(item, orderType)}</p>
                        {(item as any).cookingTime > 0 && (
                          <span className="text-[9px] text-muted-foreground flex items-center gap-0.5 font-medium bg-muted/50 px-1.5 py-0.5 rounded-md"><Timer className="h-2.5 w-2.5" />{(item as any).cookingTime}m</span>
                        )}
                      </div>
                    </div>
                  </button>
                  {expandedItemId === item.id && (
                    <div className="col-span-full bg-card border border-primary/20 rounded-xl p-3 shadow-lg animate-in slide-in-from-top-2">
                      <div className="flex items-center gap-3 mb-3">
                        {item.image ? (
                          <img src={item.image} alt={item.name} className="h-12 w-12 rounded-lg object-cover" />
                        ) : (
                          <div className="h-12 w-12 rounded-lg gradient-primary flex items-center justify-center text-primary-foreground font-bold">{item.name.charAt(0)}</div>
                        )}
                        <div>
                          <p className="font-semibold text-sm">{item.name}</p>
                          {(() => {
                            const selectedVariantObj = selectedVariant ? (item as any).variants?.find((v: any) => v.name === selectedVariant) : null;
                            const basePrice = selectedVariantObj ? resolvePrice(selectedVariantObj, orderType) : resolvePrice(item, orderType);
                            const itemMods: any[] = (item as any).modifiers || [];
                            const modCost = Object.entries(selectedModifierQtys).reduce((s, [mId, q]) => {
                              const mod = itemMods.find((m: any) => m.id === mId || m.modifierId === mId) || modifiers.find(m => m.id === mId);
                              const unitPrice = resolveModifierPrice(mod, selectedVariantObj?.id);
                              return s + (unitPrice * q);
                            }, 0);
                            return (
                              <p className="text-primary font-bold text-sm">
                                {effectiveSettings.currency} {basePrice + modCost}
                                {modCost > 0 && <span className="text-[10px] text-muted-foreground font-normal ml-1">(+{modCost} extras)</span>}
                              </p>
                            );
                          })()}
                        </div>
                      </div>
                      {/* Variants */}
                      {(item as any).variants && (item as any).variants.length > 0 && (
                        <>
                          <p className="text-xs font-medium text-muted-foreground mb-2">Select Size:</p>
                          <div className="flex flex-wrap gap-2 mb-3">
                            {(item as any).variants.map((v: any) => {
                              const vAvail = calculateFoodAvailability((item as any).recipes || [], v.id, ingredientStockMap, productionStockMap);
                              const isOutOfStock = vAvail.isRestricted && vAvail.availableQuantity === 0;
                              return (
                                <button
                                  key={v.name}
                                  disabled={isOutOfStock}
                                  onClick={() => {
                                    if (isOutOfStock) {
                                      toast.error(`${item.name} (${v.name}) is out of stock based on ingredient stock`);
                                      return;
                                    }
                                    setSelectedVariant(selectedVariant === v.name ? null : v.name);
                                  }}
                                  className={cn(
                                    "px-3 py-2 rounded-lg border text-xs font-medium transition-all flex items-center gap-1",
                                    selectedVariant === v.name
                                      ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                                      : "border-border hover:border-primary/50 hover:bg-muted/50",
                                    isOutOfStock && "opacity-50 cursor-not-allowed bg-muted text-muted-foreground line-through hover:border-border hover:bg-muted"
                                  )}
                                >
                                  {v.name} <span className="text-muted-foreground ml-1">{effectiveSettings.currency}{resolvePrice(v, orderType)}</span>
                                  {isOutOfStock && <span className="text-[10px] text-destructive font-semibold ml-1">(Out of Stock)</span>}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                      {/* Modifiers — filtered by active variant */}
                      {(() => {
                        const selectedVariantObj = selectedVariant ? (item as any).variants?.find((v: any) => v.name === selectedVariant) : null;
                        const selectedVarId = selectedVariantObj?.id;
                        const itemMods: any[] = ((item as any).modifiers || [])
                          .filter((m: any) => m.status === "active" || m.status === undefined || !m.status)
                          .filter((m: any) => {
                            // If modifier has variantIds filter, only show for matching variant
                            if (!m.variantIds || m.variantIds.length === 0) return true; // applies to all
                            if (!selectedVarId) return true; // no variant selected, show all
                            return m.variantIds.includes(selectedVarId);
                          });
                        if (itemMods.length === 0) return null;
                        return (
                          <>
                            <p className="text-xs font-medium text-muted-foreground mb-2">Select Modifiers (optional):</p>
                            <div className="flex flex-wrap gap-2 mb-3">
                              {itemMods.map((m: any) => {
                                const modId = m.id || m.modifierId;
                                const qty = selectedModifierQtys[modId] || 0;
                                const isSelected = qty > 0;
                                const unitPrice = resolveModifierPrice(m, selectedVarId);
                                return (
                                  <div
                                    key={modId}
                                    className={cn(
                                      "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all select-none",
                                      isSelected
                                        ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                                        : "border-border hover:border-primary/50 hover:bg-muted/50 text-foreground"
                                    )}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedModifierQtys(prev => {
                                          const current = prev[modId] || 0;
                                          if (current > 0) {
                                            const { [modId]: _, ...rest } = prev;
                                            return rest;
                                          }
                                          return { ...prev, [modId]: 1 };
                                        });
                                      }}
                                      className="flex items-center gap-1 cursor-pointer"
                                    >
                                      <span>{m.name}</span>
                                      {unitPrice > 0 ? (
                                        <span className="text-muted-foreground font-normal">
                                          (+Rs.{unitPrice})
                                        </span>
                                      ) : (
                                        <span className="text-muted-foreground text-[10px]">Free</span>
                                      )}
                                    </button>

                                    {isSelected && (
                                      <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-primary/30">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedModifierQtys(prev => {
                                              const current = prev[modId] || 1;
                                              if (current <= 1) {
                                                const { [modId]: _, ...rest } = prev;
                                                return rest;
                                              }
                                              return { ...prev, [modId]: current - 1 };
                                            });
                                          }}
                                          className="h-5 w-5 rounded bg-primary/20 hover:bg-primary/30 flex items-center justify-center text-primary font-bold transition-colors cursor-pointer"
                                        >
                                          -
                                        </button>
                                        <span className="w-4 text-center font-bold text-xs">{qty}</span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedModifierQtys(prev => ({
                                              ...prev,
                                              [modId]: (prev[modId] || 0) + 1,
                                            }));
                                          }}
                                          className="h-5 w-5 rounded bg-primary/20 hover:bg-primary/30 flex items-center justify-center text-primary font-bold transition-colors cursor-pointer"
                                        >
                                          +
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        );
                      })()}
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="text-xs" onClick={() => { addDirectToCart(); }}>Add Without Extras</Button>
                        <Button size="sm" className="gradient-primary text-primary-foreground text-xs" onClick={() => {
                          if (!pendingItem) return;
                          const selectedVariantObj = selectedVariant ? (item as any).variants?.find((v: any) => v.name === selectedVariant) : null;
                          const selectedVarId = selectedVariantObj?.id;
                          const variantPrice = selectedVariantObj ? resolvePrice(selectedVariantObj, orderType) : resolvePrice(item, orderType);
                          const allMods: any[] = (item as any).modifiers || modifiers;
                          const modifiersCost = Object.entries(selectedModifierQtys).reduce((sum, [mId, modQty]) => {
                            const mod = allMods.find((m: any) => m.id === mId || m.modifierId === mId) || modifiers.find((m: any) => m.id === mId);
                            const unitPrice = resolveModifierPrice(mod, selectedVarId);
                            return sum + (unitPrice * modQty);
                          }, 0);
                          const variantLabel = selectedVariant ? ` (${selectedVariant})` : "";
                          const modLabels = Object.entries(selectedModifierQtys).map(([mId, modQty]) => {
                            const mod = allMods.find((m: any) => m.id === mId || m.modifierId === mId) || modifiers.find((m: any) => m.id === mId);
                            const name = mod?.name || "";
                            const unitPrice = resolveModifierPrice(mod, selectedVarId);
                            const pricePart = unitPrice > 0 ? ` (+Rs.${unitPrice * modQty})` : "";
                            return modQty > 1 ? `${name} x${modQty}${pricePart}` : `${name}${pricePart}`;
                          });
                          const modifierIds = Object.entries(selectedModifierQtys).map(([mId, modQty]) => ({
                            modifierId: mId,
                            qty: modQty,
                          }));
                          setCart(prev => [...prev, {
                            id: `${item.id}-${Date.now()}`, name: `${item.name}${variantLabel}`,
                            price: variantPrice + modifiersCost, qty: 1, discount: 0,
                            modifiers: modLabels,
                            modifierIds,
                            cookingTime: (item as any).cookingTime || 0,
                            menuItemId: item.id, variantId: selectedVariantObj?.id || null,
                          }]);
                          setExpandedItemId(null);
                          setPendingItem(null);
                          setSelectedVariant(null);
                          setSelectedModifierQtys({});
                          toast.success(`${item.name}${variantLabel} added`);
                        }}>Add to Cart</Button>
                        <Button size="sm" variant="ghost" className="text-xs ml-auto" onClick={() => { setExpandedItemId(null); setPendingItem(null); setSelectedVariant(null); setSelectedModifierQtys({}); }}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </React.Fragment>
                );
              })
            )}
          </div>
        </div>


      {/* Customizable Deal — group-selection dialog */}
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
                        const menuItem: any = foodMenuItems.find((m) => m.id === o.menuItemId);
                        const variant = o.variantId ? menuItem?.variants?.find((v: any) => v.id === o.variantId) : undefined;
                        const isChecked = selected.includes(key);
                        const optionOutOfStock = isMenuItemOutOfStock(o.menuItemId, o.variantId);
                        return (
                          <div
                            key={key}
                            role="button"
                            tabIndex={optionOutOfStock ? -1 : 0}
                            onClick={() => !optionOutOfStock && toggleDealOption(g.id, key, g.maxSelections)}
                            onKeyDown={(e) => {
                              if ((e.key === " " || e.key === "Enter") && !optionOutOfStock) {
                                e.preventDefault();
                                toggleDealOption(g.id, key, g.maxSelections);
                              }
                            }}
                            className={cn(
                              "w-full flex items-start gap-3 p-3 rounded-xl border text-left text-sm transition-colors cursor-pointer select-none",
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
                          </div>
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
              <Label htmlFor="deal-picker-item" className="text-xs font-semibold text-foreground">Item</Label>
              <Select
                value={pickedDealItemId}
                onValueChange={(v) => { setPickedDealItemId(v); setPickedDealVariantId(null); }}
              >
                <SelectTrigger id="deal-picker-item" className="h-9 text-xs"><SelectValue placeholder="Select an item" /></SelectTrigger>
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
                  <Label htmlFor="deal-picker-size" className="text-xs font-semibold text-foreground">Size</Label>
                  <Select value={pickedDealVariantId || ""} onValueChange={setPickedDealVariantId}>
                    <SelectTrigger id="deal-picker-size" className="h-9 text-xs"><SelectValue placeholder="Select a size" /></SelectTrigger>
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
              <Label htmlFor="deal-picker-qty" className="text-xs font-semibold text-foreground">Quantity</Label>
              <Input
                id="deal-picker-qty"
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

      {/* Add Customer Dialog */}
      <Dialog open={showCustomerAdd} onOpenChange={setShowCustomerAdd}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle>Quick Add Customer</DialogTitle>
            <DialogDescription className="sr-only">Quickly register a new customer</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={newCustomer.name} onChange={(e) => setNewCustomer((p) => ({ ...p, name: e.target.value }))} placeholder="Customer name *" />
            <Input value={newCustomer.phone} maxLength={12} onChange={(e) => setNewCustomer((p) => ({ ...p, phone: formatPakistaniPhone(e.target.value) }))} placeholder="Phone number (11 Digits) *" />
            <Input value={newCustomer.email} onChange={(e) => setNewCustomer((p) => ({ ...p, email: e.target.value }))} placeholder="Email (optional)" />
            <Input value={newCustomer.address} onChange={(e) => setNewCustomer((p) => ({ ...p, address: e.target.value }))} placeholder="Address (optional)" />
            <div>
              <Label className="text-xs mb-1">Customer Type</Label>
              <Select value={newCustomer.customerType} onValueChange={(v) => setNewCustomer((p) => ({ ...p, customerType: v }))}>
                <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="walk-in">Walk-in</SelectItem>
                  <SelectItem value="regular">Regular</SelectItem>
                  {["Super Admin", "Admin", "Manager"].includes(user?.role ?? "") && <SelectItem value="corporate">Corporate</SelectItem>}
                  <SelectItem value="vip">VIP</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCustomerAdd(false)}>Cancel</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={addNewCustomer}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Order Dialog */}
      {/* Shared cart confirm — replaces the browser's native window.confirm,
          which rendered an unthemed "localhost:8080 says" OS box on the till. */}
      <AlertDialog open={confirmPrompt !== null} onOpenChange={(open) => { if (!open) setConfirmPrompt(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmPrompt?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirmPrompt?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmPrompt?.onConfirm();
                setConfirmPrompt(null);
              }}
            >
              {confirmPrompt?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showConfirmOrder} onOpenChange={setShowConfirmOrder}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Order</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-left">
                <p>Type: <strong>{orderType}</strong>{tableNumber ? ` — Table ${tableNumber}` : ""}</p>
                <p>Customer: <strong>{selectedCustomerData?.name || "Walk-in"}</strong></p>
                <p>Items: <strong>{cart.length}</strong></p>
                {loadedAdvancePayment > 0 ? (
                  <div className="bg-muted/60 p-3 rounded-xl border border-border/60 space-y-1.5 text-xs text-foreground mt-2">
                    <div className="flex justify-between"><span>Gross Order Total:</span><span className="font-mono font-bold">Rs. {total.toLocaleString()}</span></div>
                    <div className="flex justify-between text-success font-semibold"><span>Advance Deposit Paid ({loadedAdvanceMethod}):</span><span className="font-mono">- Rs. {loadedAdvancePayment.toLocaleString()}</span></div>
                    <div className="flex justify-between font-semibold text-sm pt-1.5 border-t border-border text-primary"><span>Net Payable:</span><span className="font-mono">Rs. {netPayable.toLocaleString()}</span></div>
                  </div>
                ) : (
                  <p className="text-lg font-bold text-primary">Total: Rs. {total.toLocaleString()}</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="gradient-primary text-primary-foreground" onClick={confirmPlaceOrder}>
              Continue to Payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Finalize Sale Dialog — High-craft unified checkout */}
      <Dialog open={showFinalizeSale} onOpenChange={setShowFinalizeSale}>
        <DialogContent className="max-w-[95vw] md:max-w-4xl lg:max-w-5xl p-4 sm:p-6 gap-0 overflow-hidden">

          {/* Modal Header with Icon Badge */}
          <div className="flex items-center justify-between gap-2 pr-7 pb-3 border-b border-border/40">
            <div className="flex items-center gap-2.5 text-left">
              <div className="h-9 w-9 shrink-0 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-inner">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-foreground tracking-tight">Payment Checkout</DialogTitle>
                <DialogDescription className="text-[11px] text-muted-foreground">Select method &amp; confirm settlement</DialogDescription>
              </div>
            </div>
            <Badge variant="outline" className="shrink-0 whitespace-nowrap text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 border-primary/40 text-primary bg-primary/10 rounded-full">
              {orderType}{tableNumber ? ` · Table ${tableNumber}` : ""}
            </Badge>
          </div>

          <div className="pt-4 max-h-[82vh] overflow-y-auto pr-0.5 grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6 items-start">
            {/* LEFT COLUMN: Order Details & Digital Receipt Card */}
            <div className="bg-muted/30 p-3.5 sm:p-4 rounded-2xl border border-border/60 space-y-3 h-full flex flex-col justify-between">
              <div className="space-y-3">
                {/* Header: Customer & Channel / Table */}
                <div className="flex justify-between items-center text-xs pb-2 border-b border-border/50">
                  <div className="flex items-center gap-1.5 font-bold text-foreground">
                    <User className="h-3.5 w-3.5 text-primary" />
                    <span className="truncate max-w-[200px]">
                      {selectedCustomerData?.name || "Walk-in Customer"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 bg-background border-border/70">
                      {orderType}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground font-mono font-medium">
                      {cart.reduce((s, c) => s + c.qty, 0)} {cart.reduce((s, c) => s + c.qty, 0) === 1 ? "item" : "items"}
                    </span>
                  </div>
                </div>

                {/* Items List - Grouped with Deals & Combos support */}
                <div className="bg-background/80 dark:bg-background/50 rounded-xl p-3 border border-border/50 space-y-2.5 max-h-56 md:max-h-[300px] overflow-y-auto scrollbar-thin">
                  {cartDisplayRows.map((row) => {
                    if (row.kind === "deal") {
                      const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
                      const discount = row.items.reduce((s, i) => s + i.discount, 0);
                      const netTotal = gross - discount;

                      return (
                        <div key={row.dealLineId} className="space-y-1 pb-2 border-b border-border/30 last:border-0 last:pb-0">
                          <div className="flex justify-between items-center text-xs">
                            <div className="flex items-center gap-1.5 min-w-0 pr-2">
                              <Badge variant="outline" className="text-[9px] font-semibold text-primary border-primary/30 bg-primary/10 px-1.5 py-0 h-4 uppercase tracking-wider shrink-0 gap-0.5">
                                <Gift className="h-2.5 w-2.5" /> Deal
                              </Badge>
                              <span className="font-bold text-foreground truncate">{row.dealName}</span>
                            </div>
                            <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                              Rs. {netTotal.toLocaleString()}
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
                    const lineGross = item.price * item.qty;
                    const lineNet = lineGross - item.discount;

                    return (
                      <div key={item.id} className="space-y-0.5 pb-1.5 border-b border-border/30 last:border-0 last:pb-0">
                        <div className="flex justify-between items-center text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 pr-2">
                            <span className="inline-flex items-center justify-center h-4 px-1 rounded bg-muted text-foreground font-mono font-bold text-[10px]">
                              {item.qty}x
                            </span>
                            <span className="font-semibold text-foreground truncate">{item.name}</span>
                          </div>
                          <span className="font-mono font-bold text-foreground shrink-0 tabular-nums text-xs">
                            Rs. {lineNet.toLocaleString()}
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
              </div>

              {/* Financial Calculation Breakdown */}
              <div className="space-y-1.5 pt-2 text-xs border-t border-border/50">
                <div className="flex justify-between text-muted-foreground text-[11px]">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">Rs. {itemsSubtotal.toLocaleString()}</span>
                </div>
                {orderDiscount > 0 && (
                  <div className="flex justify-between text-destructive text-[11px]">
                    <span>Order Discount</span>
                    <span className="font-mono tabular-nums">-Rs. {orderDiscount.toLocaleString()}</span>
                  </div>
                )}
                {dealDiscount > 0 && dealPreview && (
                  <div className="flex justify-between text-success font-medium text-[11px]">
                    <span className="flex items-center gap-1">
                      <Tag className="h-3 w-3" />
                      {dealPreview.dealName}
                    </span>
                    <span className="font-mono tabular-nums">-Rs. {dealDiscount.toLocaleString()}</span>
                  </div>
                )}
                {pointsDiscount > 0 && (
                  <div className="flex justify-between text-success font-medium text-[11px]">
                    <span className="flex items-center gap-1"><Coins className="h-3 w-3" />{usedPoints.toLocaleString()} points</span>
                    <span className="font-mono tabular-nums">-Rs. {pointsDiscount.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between text-muted-foreground text-[11px]">
                  <span>Tax ({Math.round(taxRate * 100)}%)</span>
                  <span className="font-mono tabular-nums">Rs. {tax.toLocaleString()}</span>
                </div>
                {loadedAdvancePayment > 0 && (
                  <div className="flex justify-between text-success font-semibold text-[11px]">
                    <span>Advance Deposit Paid ({loadedAdvanceMethod})</span>
                    <span className="font-mono tabular-nums">-Rs. {loadedAdvancePayment.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2.5 border-t border-border/60">
                  <span className="uppercase tracking-wider text-xs font-bold text-muted-foreground">Order Total</span>
                  <span className="text-2xl lg:text-3xl font-bold text-primary font-mono tracking-tight tabular-nums">
                    {effectiveSettings.currency} {netPayable.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Payment Methods, Delivery Modes, Settlement & Action Button */}
            <div className="space-y-3">
              {/* Delivery Payment Mode Selector */}
              {orderType === "Delivery" && !loadedAdvancePayment && (
                <div className="bg-muted/20 p-3 rounded-2xl border border-border/50 space-y-2">
                  <div className="flex justify-between items-center text-xs font-semibold">
                    <span className="uppercase tracking-wider text-muted-foreground text-[10px]">Delivery Mode</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(["cod", "advance", "prepaid"] as const).map(mode => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => { setDeliveryPayMode(mode); setAdvanceEntries([]); setAdvanceAmount(0); }}
                        className={cn(
                          "flex flex-col items-center justify-center gap-1 h-12 rounded-xl border text-[11px] font-semibold transition-all",
                          deliveryPayMode === mode
                            ? "border-2 border-primary bg-primary/10 text-primary font-bold shadow-xs"
                            : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        )}
                      >
                        {mode === "cod"     && <><Truck className="h-4 w-4" /><span>COD</span></>}
                        {mode === "advance" && <><Wallet className="h-4 w-4" /><span>Advance</span></>}
                        {mode === "prepaid" && <><CheckCircle2 className="h-4 w-4" /><span>Prepaid</span></>}
                      </button>
                    ))}
                  </div>
                  {deliveryPayMode === "cod" && (
                    <p className="text-[11px] text-warning mt-1 flex items-center gap-1.5 bg-warning/10 border border-warning/20 rounded-xl p-2 font-medium">
                      <Truck className="h-4 w-4 shrink-0" />Rider will collect <strong>Rs. {total.toLocaleString()}</strong> at doorstep
                    </p>
                  )}
                </div>
              )}

              {/* Delivery Advance Setup */}
              {orderType === "Delivery" && deliveryPayMode === "advance" && !loadedAdvancePayment && (
                <div className="bg-muted/20 p-3.5 rounded-2xl border border-border/50 space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-muted-foreground text-[11px]">Select Advance Method &amp; Amount</span>
                    <span className="text-muted-foreground font-mono text-[11px]">Total: Rs. {total.toLocaleString()}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(effectiveSettings?.paymentMethods ?? ["Cash", "JazzCash", "EasyPaisa"]).map(pm => {
                      const IconComponent = getPaymentIcon(pm);
                      return (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setAdvanceMethod(pm)}
                          className={cn(
                            "flex items-center justify-center gap-2 h-9 rounded-xl border text-xs font-semibold transition-all",
                            advanceMethod === pm
                              ? "border-2 border-primary bg-primary/10 text-primary font-bold shadow-xs"
                              : "border-border/60 text-muted-foreground hover:bg-muted/50"
                          )}
                        >
                          <IconComponent className="h-3.5 w-3.5" />{pm}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground">Rs.</span>
                      <Input
                        type="number"
                        step="1"
                        placeholder="Advance amount"
                        value={advanceAmount ? Math.round(advanceAmount) : ""}
                        onChange={e => {
                          const val = e.target.value;
                          setAdvanceAmount(val === "" ? 0 : Math.round(Number(val)) || 0);
                        }}
                        className="h-10 pl-9 text-sm font-mono font-bold rounded-xl"
                      />
                    </div>
                    <Button
                      size="sm"
                      className="h-10 px-4 shrink-0 gap-1.5 gradient-primary text-primary-foreground font-bold rounded-xl shadow-xs"
                      onClick={() => {
                        if (advanceAmount <= 0) { toast.error("Enter advance amount"); return; }
                        if (advanceAmount >= total) {
                          toast.info("Converted to Full Prepaid");
                          setDeliveryPayMode("prepaid");
                          setFinalizeMethod(advanceMethod);
                          setGivenAmount(total);
                          setAdvanceAmount(0);
                          return;
                        }
                        setAdvanceEntries(prev => [...prev, { id: `adv-${Date.now()}`, method: advanceMethod, amount: advanceAmount }]);
                        setAdvanceAmount(0);
                      }}
                    >
                      <Plus className="h-4 w-4" />Add
                    </Button>
                  </div>
                  {advanceEntries.map(e => (
                    <div key={e.id} className="flex items-center justify-between text-xs bg-muted/40 border border-border/40 rounded-xl pl-3 pr-1 py-1">
                      <span className="font-semibold text-foreground">{e.method}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-success tabular-nums">Rs. {e.amount.toLocaleString()}</span>
                        <Button type="button" variant="ghost" size="icon" onClick={() => setAdvanceEntries(prev => prev.filter(x => x.id !== e.id))} className="h-9 w-9 text-destructive/70 hover:text-destructive hover:bg-destructive/10 transition-colors" title="Remove payment entry">
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {advanceEntries.length > 0 && (
                    <div className="text-xs bg-warning/10 border border-warning/20 rounded-xl px-3 py-2 flex justify-between font-bold text-warning">
                      <span>Rider Collects at Doorstep:</span>
                      <span className="font-mono tabular-nums">Rs. {deliveryBalance.toLocaleString()}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Unified Settlement Card */}
              {(orderType !== "Delivery" || deliveryPayMode === "prepaid" || loadedAdvancePayment > 0) && (
                <div className="bg-muted/20 p-3.5 rounded-2xl border border-border/50 space-y-3">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-muted-foreground text-[11px] uppercase tracking-wider">Payment Method &amp; Amount</span>
                    <span className="font-mono text-muted-foreground text-[11px]">
                      {paymentEntries.length > 0 ? (
                        totalPaid > netPayable ? (
                          <span className="text-success font-bold">Change: Rs. {(totalPaid - netPayable).toLocaleString()}</span>
                        ) : (
                          <>Remaining: <strong className={cn(totalDue > 0 ? "text-warning font-bold" : "text-success font-bold")}>Rs. {totalDue.toLocaleString()}</strong></>
                        )
                      ) : (
                        <>Due: <strong className="text-foreground font-bold">Rs. {netPayable.toLocaleString()}</strong></>
                      )}
                    </span>
                  </div>

                  {/* Method Chips */}
                  <div className="grid grid-cols-2 gap-2">
                    {(effectiveSettings?.paymentMethods ?? ["Cash", "JazzCash", "EasyPaisa", "Credit Card"]).map(pm => {
                      const IconComponent = getPaymentIcon(pm);
                      const isSelected = finalizeMethod === pm;
                      return (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => {
                            setFinalizeMethod(pm);
                          }}
                          className={cn(
                            "flex items-center justify-center gap-2 h-10 rounded-xl border text-xs font-semibold transition-all",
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

                  {/* Amount Input with Add Split Button */}
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground">Rs.</span>
                      <Input
                        type="number"
                        step="1"
                        placeholder={`Amount (Due: ${paymentEntries.length > 0 ? Math.round(totalDue) : Math.round(netPayable)})`}
                        value={givenAmount === 0 ? "" : Math.round(givenAmount)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGivenAmount(val === "" ? 0 : Math.round(Number(val)) || 0);
                        }}
                        className="h-10 pl-9 text-sm font-mono font-bold rounded-xl border-border/70 focus:border-primary focus:ring-1 focus:ring-primary"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="h-10 px-4 shrink-0 gap-1.5 gradient-primary text-primary-foreground font-bold rounded-xl shadow-xs"
                      onClick={addPaymentEntry}
                    >
                      <Plus className="h-4 w-4" />Add
                    </Button>
                  </div>

                  {/* Added Payment Entries List */}
                  {paymentEntries.length > 0 && (
                    <div className="space-y-1.5 pt-0.5">
                      {paymentEntries.map(e => (
                        <div key={e.id} className="flex items-center justify-between text-xs bg-muted/40 border border-border/40 rounded-xl pl-3 pr-1 py-1">
                          <span className="font-semibold text-foreground">{e.method}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-success tabular-nums">Rs. {e.amount.toLocaleString()}</span>
                            <Button type="button" variant="ghost" size="icon" onClick={() => removePaymentEntry(e.id)} className="h-9 w-9 text-destructive/70 hover:text-destructive hover:bg-destructive/10 transition-colors" title="Remove payment entry">
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))}

                      <div className="flex justify-between items-center pt-2 border-t border-border/40 text-xs">
                        <span className="text-muted-foreground font-medium">Total Settled:</span>
                        <span className={cn("font-mono font-bold tabular-nums", totalPaid >= netPayable ? "text-success" : "text-warning")}>
                          Rs. {totalPaid.toLocaleString()} / Rs. {netPayable.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Change Return Banner when customer overpays */}
                  {totalPaid > netPayable && (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-success/10 border border-success/30 text-success text-xs font-bold transition-all animate-in fade-in">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-success" />
                        <span>Change Return:</span>
                      </span>
                      <span className="font-mono text-sm tabular-nums">Rs. {(totalPaid - netPayable).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Primary Action Button */}
              {(() => {
                const isReady = !isSubmitting && (
                  (orderType === "Delivery" && deliveryPayMode === "cod" && !loadedAdvancePayment) ||
                  (isDeliveryAdvance && isAdvanceSufficient) ||
                  (paymentEntries.length > 0 && totalPaid >= netPayable)
                );

                return (
                  <div className="pt-1">
                    <Button
                      className={cn(
                        "w-full h-12 text-sm font-bold rounded-2xl gap-2 transition-all active:scale-[0.99] shadow-md",
                        isReady && !isSubmitting
                          ? "gradient-primary text-primary-foreground font-semibold shadow-primary/20"
                          : "bg-muted text-muted-foreground opacity-50 cursor-not-allowed"
                      )}
                      onClick={handleFinalizeSubmit}
                      disabled={!isReady || isSubmitting}
                    >
                      {isSubmitting
                        ? <><Loader2 className="h-4 w-4 animate-spin" />Processing Order...</>
                        : <><Check className="h-4 w-4" />Confirm &amp; Place Order</>}
                    </Button>
                  </div>
                );
              })()}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invoice Preview Dialog */}
      <Dialog open={showInvoice} onOpenChange={setShowInvoice}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Invoice Preview</DialogTitle>
            <DialogDescription className="sr-only">Print or preview invoice</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="text-center space-y-1">
              <Flame className="h-6 w-6 mx-auto text-primary" />
              <p className="font-bold text-primary">{effectiveSettings.restaurantName || "OVENISTO"}</p>
              <p className="text-xs text-muted-foreground">{effectiveSettings.address} — {effectiveSettings.phone}</p>
            </div>
            <Separator />
            <div className="text-xs space-y-0.5">
              <p>Customer: <strong>{selectedCustomerData?.name || "Walk-in"}</strong> {selectedCustomerData?.phone ? `(${selectedCustomerData.phone})` : ""} | Type: <strong>{orderType}</strong></p>
              {selectedCustomerData?.address && <p className="text-muted-foreground text-[11px]">Address: {selectedCustomerData.address}</p>}
            </div>
            <Table>
              <TableHeader><TableRow><TableHead className="text-xs">Item</TableHead><TableHead className="text-xs text-center">Qty</TableHead><TableHead className="text-xs text-right">Total</TableHead></TableRow></TableHeader>
              <TableBody>{cartDisplayRows.map((row) => {
                if (row.kind === "deal") {
                  const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
                  const discount = row.items.reduce((s, i) => s + i.discount, 0);
                  return (
                    <TableRow key={row.dealLineId}>
                      <TableCell className="text-xs">
                        <span className="font-semibold text-primary">{row.dealName}</span>
                        <p className="text-muted-foreground">{row.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
                      </TableCell>
                      <TableCell className="text-xs text-center">—</TableCell>
                      <TableCell className="text-xs text-right">Rs. {(gross - discount).toLocaleString()}</TableCell>
                    </TableRow>
                  );
                }
                const c = row.item;
                return <TableRow key={c.id}><TableCell className="text-xs">{c.name}</TableCell><TableCell className="text-xs text-center">{c.qty}</TableCell><TableCell className="text-xs text-right">Rs. {((c.price * c.qty) - c.discount).toLocaleString()}</TableCell></TableRow>;
              })}</TableBody>
            </Table>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span>Subtotal</span><span>Rs. {itemsSubtotal.toLocaleString()}</span></div>
              {orderDiscount > 0 && <div className="flex justify-between"><span>Discount</span><span className="text-destructive">-Rs. {orderDiscount.toLocaleString()}</span></div>}
              {dealDiscount > 0 && dealPreview && <div className="flex justify-between"><span className="truncate pr-2">{dealPreview.code ? `${dealPreview.dealName} (${dealPreview.code})` : dealPreview.dealName}</span><span className="text-success shrink-0">-Rs. {dealDiscount.toLocaleString()}</span></div>}
              {pointsDiscount > 0 && <div className="flex justify-between"><span>{usedPoints.toLocaleString()} points</span><span className="text-success shrink-0">-Rs. {pointsDiscount.toLocaleString()}</span></div>}
              <div className="flex justify-between"><span>Tax</span><span>Rs. {tax.toLocaleString()}</span></div>
              <Separator />
              <div className="flex justify-between font-bold text-sm"><span>Gross Total</span><span>Rs. {total.toLocaleString()}</span></div>
              {loadedAdvancePayment > 0 && (
                <>
                  <div className="flex justify-between text-success font-semibold"><span>Advance Deposit ({loadedAdvanceMethod})</span><span>- Rs. {loadedAdvancePayment.toLocaleString()}</span></div>
                  <Separator />
                  <div className="flex justify-between font-semibold text-base"><span>Net Payable / Balance</span><span className="text-primary">Rs. {netPayable.toLocaleString()}</span></div>
                </>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowInvoice(false)}>Close</Button>
            <Button variant="outline" onClick={() => generateInvoicePDF({
              orderNumber: "—", date: new Date().toISOString().split("T")[0], time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
              orderType, tableNumber: tableNumber || undefined, customer: selectedCustomerData?.name || "Walk-in",
              phone: selectedCustomerData?.phone || "", staff: selectedStaff, paymentMethod: finalizeMethod,
              items: cartDisplayRows.map((row) => row.kind === "deal"
                ? {
                    name: row.dealName,
                    qty: 1,
                    price: row.items.reduce((s, i) => s + i.price * i.qty, 0),
                    discount: row.items.reduce((s, i) => s + i.discount, 0),
                    dealItemsLabel: row.items.map((i) => `${i.qty}x ${i.name}`).join(", "),
                  }
                : { name: row.item.name, qty: row.item.qty, price: row.item.price, discount: row.item.discount }
              ),
              // The PDF has one discount line, so the manual discount and the
              // order-level deal are summed into it — same as what the server
              // stores on order.discount.
              subtotal: itemsSubtotal, discount: orderDiscount + dealDiscount + pointsDiscount, tax, total, advancePayment: loadedAdvancePayment || undefined,
            })}><Download className="h-4 w-4 mr-1" />PDF</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" />Print</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Order Placed Print Options & Thermal Preview Modal */}
      <OrderPlacedPrintModal
        open={showOrderPlacedModal}
        onOpenChange={(open) => {
          setShowOrderPlacedModal(open);
          if (!open) setSlipDirectMode(undefined);
        }}
        slipData={placedOrderSlip}
        directMode={slipDirectMode}
      />

      <WebsitePickupPaymentDialog
        order={payingPickup}
        paymentMethods={pickupPaymentMethods}
        taxPercent={effectiveSettings?.taxRate ?? 16}
        onOpenChange={(open) => { if (!open) setPayingPickup(null); }}
        onBeforeWrite={markMine}
        onDone={handlePickupCollected}
      />

      {/* KOT Dialog */}
      <Dialog open={showKOT} onOpenChange={setShowKOT}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="sr-only">
            <DialogTitle>Kitchen Order Ticket</DialogTitle>
            <DialogDescription>Kitchen order ticket details and printing preview</DialogDescription>
          </DialogHeader>
          <div className="space-y-4" id="kot-print">
            <div className="text-center border-b pb-3">
              <p className="font-bold text-lg">KITCHEN ORDER TICKET</p>
              <p className="text-2xl font-bold text-primary">{kotOrderNumber || "NEW"}</p>
              {isUrgent && <Badge className="bg-destructive text-destructive-foreground mt-1 text-sm px-4"><Zap className="h-3.5 w-3.5 mr-1" />URGENT ORDER</Badge>}
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <p>Date: {new Date().toLocaleDateString()}</p>
              <p>Time: {new Date().toLocaleTimeString()}</p>
              <p>Type: <strong>{kotOrderType}</strong></p>
              {kotTableNumber && <p>Table: <strong>#{kotTableNumber}</strong></p>}
              {kotStaffName && <p>Waiter: <strong>{kotStaffName}</strong></p>}
            </div>
            <Separator />
            <div className="space-y-2">
              {kotItems.length > 0 ? kotItems.map((item) => (
                <div key={item.id} className="flex justify-between items-start">
                  <div className="flex-1">
                    {(item as CartItem).dealName && (
                      <p className="text-[10px] font-bold text-primary uppercase tracking-wide">{(item as CartItem).dealName}</p>
                    )}
                    <p className="font-bold text-lg">{item.qty}x {item.name}</p>
                    {item.modifiers && item.modifiers.length > 0 && (
                      <p className="text-sm text-muted-foreground ml-4">&rarr; {item.modifiers.join(", ")}</p>
                    )}
                    {item.notes && (
                      <p className="text-sm text-warning ml-4 italic">Note: {item.notes}</p>
                    )}
                  </div>
                  {(item as CartItem).cookingTime ? (
                    <Badge variant="outline" className="text-[10px] shrink-0 ml-2">
                      <Timer className="h-3 w-3 mr-0.5" />{(item as CartItem).cookingTime}m
                    </Badge>
                  ) : null}
                </div>
              )) : <p className="text-muted-foreground text-xs">No items</p>}
            </div>
            {kotItems.length > 0 && (() => {
              const maxCookTime = Math.max(...kotItems.map(i => (i as CartItem).cookingTime || 0));
              return maxCookTime > 0 ? (
                <div className="border-t pt-3 flex items-center justify-between bg-primary/5 rounded-lg px-3 py-2">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-4 w-4 text-primary" />
                    <span className="text-sm font-semibold">Est. Cooking Time</span>
                  </div>
                  <Badge className="gradient-primary text-primary-foreground text-sm px-3">{maxCookTime} min</Badge>
                </div>
              ) : null;
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowKOT(false)}>Close</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={() => { window.print(); setShowKOT(false); }}><Printer className="h-4 w-4 mr-1" />Print KOT</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Order Status Sheet */}
      <Sheet open={showOrderStatus} onOpenChange={setShowOrderStatus}>
        <SheetContent side="right" className="w-full sm:max-w-none sm:w-[600px] md:w-[700px] lg:w-[800px] xl:w-[850px] p-0 flex flex-col">
          <SheetHeader className="sr-only">
            <SheetTitle>Live Order Status Tracking</SheetTitle>
            <SheetDescription>Real-time order tracking and status management sheet</SheetDescription>
          </SheetHeader>
          <div className="p-4 sm:p-5 border-b bg-card space-y-3 sm:space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-3 pr-8">
              <h2 className="font-bold text-base sm:text-xl flex items-center gap-2.5 text-foreground">
                <ClipboardList className="h-6 w-6 shrink-0 text-primary" />
                Live Order Status Tracking
              </h2>
              <Badge variant="outline" className="shrink-0 whitespace-nowrap text-xs font-bold px-3 py-1 rounded-xl bg-primary/10 text-primary border-primary/30">
                {activeOrdersCount} Active
              </Badge>
            </div>

            {/* Clickable Status Filter Cards — Pending, Preparing, Ready, Completed */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <StatusFilterTile status="pending" label="Pending" icon={Clock} count={ordersByStatus.pending.length} active={orderStatusTab === "pending"} onClick={() => setOrderStatusTab("pending")} />
              <StatusFilterTile status="preparing" label="Preparing" icon={ChefHat} count={ordersByStatus.preparing.length} active={orderStatusTab === "preparing"} onClick={() => setOrderStatusTab("preparing")} />
              <StatusFilterTile status="ready" label="Ready" icon={CheckCircle2} count={ordersByStatus.ready.length} active={orderStatusTab === "ready"} onClick={() => setOrderStatusTab("ready")} />
              <StatusFilterTile status="completed" label="Completed" icon={CheckCircle2} count={ordersByStatus.completed.length} active={orderStatusTab === "completed"} onClick={() => setOrderStatusTab("completed")} />
            </div>

            {/* Order Type Sub-Filters Bar: All, Dine In, Take Away, Delivery, Self Order */}
            <div className="flex items-center gap-1.5 p-1.5 bg-muted/60 rounded-2xl border border-border/50 shadow-2xs overflow-x-auto">
              <button
                type="button"
                onClick={() => setOrderStatusTypeFilter("all")}
                className={cn(
                  "flex-1 py-1.5 px-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0",
                  orderStatusTypeFilter === "all"
                    ? "bg-card text-foreground shadow-xs border border-border font-semibold scale-[1.01]"
                    : "text-muted-foreground hover:text-foreground hover:bg-card/40"
                )}
              >
                <span>All Types</span>
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0 rounded-full font-bold">
                  {ordersByStatus[orderStatusTab].length}
                </Badge>
              </button>

              {(["Dine In", "Take Away", "Delivery", "Self Order"] as const).map(type => {
                const count = ordersByStatus[orderStatusTab].filter(o => {
                  const isSelf = o.type === "Self Order" || (o as any).staff === "Self Order" || (o as any).staffName === "Self Order" || (o as any).orderSource === "self-order";
                  if (type === "Self Order") return isSelf;
                  return o.type === type && !isSelf;
                }).length;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setOrderStatusTypeFilter(type)}
                    className={cn(
                      "flex-1 py-1.5 px-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 shrink-0",
                      orderStatusTypeFilter === type
                        ? "bg-card text-foreground shadow-xs border border-border font-semibold scale-[1.01]"
                        : "text-muted-foreground hover:text-foreground hover:bg-card/40"
                    )}
                  >
                    <span>{type}</span>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 rounded-full font-bold">
                      {count}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto flex-1 bg-background/40">
            {(() => {
              const currentList = ordersByStatus[orderStatusTab].filter(o => {
                if (orderStatusTypeFilter === "all") return true;
                const isSelf = o.type === "Self Order" || (o as any).staff === "Self Order" || (o as any).staffName === "Self Order" || (o as any).orderSource === "self-order";
                if (orderStatusTypeFilter === "Self Order") return isSelf;
                return o.type === orderStatusTypeFilter && !isSelf;
              });

              if (currentList.length === 0) {
                return (
                  <div className="text-center py-20 text-muted-foreground">
                    <ClipboardList className="h-12 w-12 mx-auto mb-3 opacity-30 text-primary" />
                    <p className="font-bold text-base text-foreground">
                      No {orderStatusTypeFilter !== "all" ? orderStatusTypeFilter : ""} {orderStatusTab} orders found
                    </p>
                    <p className="text-xs mt-1">Orders matching this filter will appear here</p>
                  </div>
                );
              }

              const status = orderStatusTab;
              return (
                <div className="space-y-3">
                  <div className="space-y-3">
                    {currentList.map(order => (
                        <Card key={order.id} className={cn(
                          "p-4 text-xs border-l-4 rounded-2xl transition-all duration-200 hover:shadow-md bg-card space-y-3 border-border/70",
                          statusTone(status).borderL
                        )}>
                          <div className="flex justify-between items-start border-b border-border/40 pb-2.5">
                            <div>
                              <span className="font-semibold text-base text-foreground">{order.orderNumber}</span>
                              <span className="text-muted-foreground text-xs ml-2 font-medium">{order.time}</span>
                            </div>
                            <Badge variant="outline" className={cn("text-xs font-semibold capitalize px-2.5 py-0.5 rounded-xl flex items-center gap-1",
                              statusTone(status).badge
                            )}>
                              {status === "pending" ? <Clock className="h-3 w-3" /> :
                               status === "preparing" ? <ChefHat className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                              {status}
                            </Badge>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <User className="h-3.5 w-3.5 shrink-0 text-primary" />
                              <span className="font-bold text-foreground truncate">{order.customer}</span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5 text-muted-foreground font-medium">
                              <Phone className="h-3 w-3" />
                              <span>{order.phone || "N/A"}</span>
                            </div>
                          </div>

                           {order.tableNumber && (
                            <div className="bg-primary/10 p-2.5 rounded-xl border border-primary/20 flex items-center justify-between font-semibold">
                              <span className="flex items-center gap-1.5 text-foreground">
                                <Utensils className="h-4 w-4 text-primary" />
                                Table: <strong className="text-primary font-semibold">Table {order.tableNumber}</strong>
                              </span>
                              <Badge variant="secondary" className="text-[10px] font-bold bg-primary/20 text-primary border-primary/30">{order.type || "Dine In"}</Badge>
                            </div>
                          )}

                          {order.type === "Delivery" && order.deliveryAddress && (
                            <div className="bg-muted/50 p-2.5 rounded-xl border border-border/40 flex items-center justify-between text-muted-foreground">
                              <div className="flex items-center gap-1.5 truncate">
                                <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="truncate text-foreground font-medium">{order.deliveryAddress}</span>
                              </div>
                              {order.rider && <Badge variant="outline" className="text-[10px] font-bold ml-2 shrink-0">{order.rider}</Badge>}
                            </div>
                          )}

                          <div className="bg-muted/40 rounded-xl p-3 border border-border/40 space-y-1.5">
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Order Items</p>
                            {order.items.map((item, idx) => (
                              <div key={idx} className="flex justify-between items-center text-xs">
                                <span className="text-foreground font-medium">
                                  {item.qty}x {item.name}
                                </span>
                                <span className="text-foreground font-bold font-mono">Rs.{item.price * item.qty}</span>
                              </div>
                            ))}
                            <div className="border-t border-border/50 pt-1.5 mt-1 flex justify-between font-semibold text-sm text-foreground">
                              <span>Total</span>
                              <span className="text-primary font-mono">Rs.{order.total}</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium px-1">
                            <span>Payment: <strong className="text-foreground">{order.paymentMethod}</strong></span>
                            <span>Staff: <strong className="text-foreground">{order.staff}</strong></span>
                          </div>

                          {(() => {
                            if (status === "ready" || status === "completed") return null;
                            const rawCookTime = Math.max(...order.items.map((i: any) => i.cookingTime || 0), 0);
                            const cookTime = rawCookTime > 0 ? rawCookTime : 10;

                            if (status === "pending") {
                              return (
                                <div className="flex items-center gap-2 bg-warning/10 border border-warning/20 p-2 rounded-xl text-xs">
                                  <Timer className="h-4 w-4 shrink-0 text-warning" />
                                  <span className="font-bold text-warning">
                                    Waiting for kitchen · {cookTime} min est.
                                  </span>
                                </div>
                              );
                            }

                            const startMs = posPreparingAtMap.current[order.id]
                              ?? ((order as any).updatedAt ? new Date((order as any).updatedAt).getTime() : null)
                              ?? statusClock;
                            const elapsedSec = Math.floor((statusClock - startMs) / 1000);
                            const totalSec = cookTime * 60;
                            const remainSec = Math.max(0, totalSec - elapsedSec);
                            const isOverdue = elapsedSec > totalSec;
                            const mm = String(Math.floor(remainSec / 60)).padStart(2, "0");
                            const ss = String(remainSec % 60).padStart(2, "0");
                            const overMin = Math.floor((elapsedSec - totalSec) / 60);
                            const overSec = (elapsedSec - totalSec) % 60;
                            return (
                              <div className={cn("flex items-center gap-2 p-2 rounded-xl text-xs font-bold border",
                                isOverdue ? "bg-destructive/10 border-destructive/30 text-destructive" :
                                remainSec <= 120 ? "bg-warning/10 border-warning/30 text-warning" : "bg-info/10 border-info/30 text-info"
                              )}>
                                <Timer className="h-4 w-4 shrink-0" />
                                <span className="tabular-nums font-mono">
                                  {isOverdue
                                    ? `Overdue ${overMin}m ${overSec}s`
                                    : `${mm}:${ss} remaining`}
                                </span>
                              </div>
                            );
                          })()}

                          {status === "completed" ? (
                            <div className="pt-1">
                              <Badge variant="outline" className={cn("w-full py-1 text-center justify-center gap-1.5 font-bold text-xs", statusTone("completed").badge)}>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Order Completed & Settled
                              </Badge>
                            </div>
                          ) : (
                            <div className="space-y-2 pt-1">
                              {status === "ready" && order.type === "Take Away" && (
                                <div className={cn("w-full flex items-center justify-center gap-1.5 text-xs font-bold py-2 rounded-xl", statusTone("ready").badge)}>
                                  <CheckCircle2 className="h-4 w-4" /> Ready — Complete via Live orders
                                </div>
                              )}

                              <div className="flex gap-2">
                                <Button size="sm" variant="outline" className="h-8 text-xs font-bold border-warning/40 text-warning hover:bg-warning/10 rounded-xl flex-1 disabled:opacity-60"
                                  disabled={myPendingCancelOrderIds.has(order.id)}
                                  onClick={() => { setModifyCancelAction("modify"); setModifyCancelReason(""); setShowModifyOrder(order.id); }}>
                                  Modify Order
                                </Button>
                                <Button size="sm" variant="outline" className="h-8 text-xs font-bold border-destructive/40 text-destructive hover:bg-destructive/10 rounded-xl flex-1 disabled:opacity-60"
                                  disabled={myPendingCancelOrderIds.has(order.id)}
                                  onClick={() => {
                                    setModifyCancelAction("cancel"); setModifyCancelReason(""); setShowModifyOrder(order.id);
                                    const orderOutletId = (order as any).outletId as string | null | undefined;
                                    setApiApprovers([]);
                                    setApiResponsibleStaff([]);
                                    userService.getStaffPicker(CANCEL_APPROVER_ROLES, orderOutletId).then(setApiApprovers).catch(() => {});
                                    userService.getStaffPicker(CANCEL_RESPONSIBLE_ROLES, orderOutletId).then(setApiResponsibleStaff).catch(() => {});
                                  }}>
                                  {myPendingCancelOrderIds.has(order.id) ? "Pending Approval" : "Cancel Order"}
                                </Button>
                              </div>
                            </div>
                          )}
                        </Card>
                      ))}
                    </div>
                  </div>
                );
            })()}
          </div>
        </SheetContent>
      </Sheet>


      {/* Future Sale Sheet */}
      <Sheet open={showFutureSale} onOpenChange={setShowFutureSale}>
        <SheetContent side="right" className="w-full sm:w-[450px] lg:w-[550px] p-0">
          <div className="p-4 border-b bg-card">
            <div className="flex items-center">
              <div>
                <h2 className="font-bold text-xl flex items-center gap-2">
                  <CalendarClock className="h-6 w-6 text-info" />
                  Future Sale
                </h2>
                <p className="text-xs text-muted-foreground">{futureOrders.length} scheduled orders</p>
              </div>
            </div>
          </div>
          <div className="p-4 space-y-3 overflow-y-auto max-h-[calc(100vh-80px)]">
            {futureOrders.length === 0 && (
              <div className="text-center py-12 text-muted-foreground">
                <CalendarClock className="h-12 w-12 mx-auto mb-3 opacity-30" />
                <p className="font-medium">No Future Orders</p>
                <p className="text-xs mt-1">Book advance orders for Iftari, celebrations, or events</p>
              </div>
            )}

            {futureOrders.map(order => {
              const daysUntil = Math.ceil((new Date(order.scheduledDate || order.date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
              const isToday = daysUntil <= 0;
              const isTomorrow = daysUntil === 1;
              const urgencyLabel = isToday ? "Today!" : isTomorrow ? "Tomorrow" : `${daysUntil} days`;
              const urgencyColor = isToday ? "bg-destructive text-destructive-foreground" : isTomorrow ? "bg-warning text-warning-foreground" : "bg-info/10 text-info";

              return (
                <Card key={order.id} className={cn(
                  "p-4 text-xs border-l-4",
                  isToday ? "border-l-destructive" : isTomorrow ? "border-l-warning" : "border-l-info"
                )}>
                  {/* Header */}
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <span className="font-bold text-sm">{order.orderNumber}</span>
                      <Badge className={cn("ml-2 text-[9px]", urgencyColor)}>{urgencyLabel}</Badge>
                    </div>
                    <Badge variant="secondary" className="text-[10px]">{order.type}</Badge>
                  </div>

                  {/* Scheduled Date/Time */}
                  <div className="flex items-center gap-2 mb-2 bg-info/5 rounded-lg px-2 py-1.5">
                    <Calendar className="h-3.5 w-3.5 text-info" />
                    <span className="font-semibold text-foreground">{order.scheduledDate}</span>
                    <span className="text-muted-foreground">at</span>
                    <span className="font-semibold text-foreground">{order.scheduledTime}</span>
                  </div>

                  {/* Customer */}
                  <div className="flex items-center gap-2 mb-2 text-muted-foreground">
                    <User className="h-3 w-3 shrink-0" />
                    <span className="font-medium text-foreground">{order.customer}</span>
                    <span>•</span>
                    <span>{order.phone}</span>
                  </div>

                  {/* Notes */}
                  {order.futureNotes && (
                    <div className="bg-warning/5 border border-warning/20 rounded-lg px-2 py-1.5 mb-2 text-foreground">
                      <span className="text-[10px] font-semibold text-warning uppercase">Note: </span>
                      {order.futureNotes}
                    </div>
                  )}

                  {/* Table / Delivery Info */}
                  {order.type === "Dine In" && order.tableNumber && (
                    <div className="flex items-center gap-1.5 mb-2 text-muted-foreground">
                      <UtensilsCrossed className="h-3 w-3" />
                      <span>Table {order.tableNumber}</span>
                    </div>
                  )}
                  {order.type === "Delivery" && order.deliveryAddress && (
                    <div className="flex items-center gap-1.5 mb-2 text-muted-foreground">
                      <MapPin className="h-3 w-3" />
                      <span className="truncate">{order.deliveryAddress}</span>
                    </div>
                  )}

                  {/* Items */}
                  <div className="bg-muted/50 rounded-lg p-2 mb-2">
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Items</p>
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between items-center py-0.5">
                        <span>{item.qty}x {item.name}</span>
                        <span className="text-muted-foreground font-medium">Rs.{item.price * item.qty}</span>
                      </div>
                    ))}
                    <div className="border-t border-border mt-1.5 pt-1.5 flex justify-between font-bold text-foreground">
                      <span>Total</span>
                      <span>Rs.{order.total}</span>
                    </div>
                  </div>

                  {/* Payment Info */}
                  <div className="flex items-center justify-between text-muted-foreground mb-3">
                    {order.advancePayment && order.advancePayment > 0 ? (
                      <span>Advance: <span className="font-bold text-success">Rs.{order.advancePayment}</span> <span className="text-muted-foreground text-[10px]">({order.paymentMethod?.match(/Advance \((.+?)\)/)?.[1] || "Cash"})</span></span>
                    ) : (
                      <span>Advance: <span className="text-warning font-medium">None</span></span>
                    )}
                    <span>Remaining: <span className="font-bold text-foreground">Rs.{order.total - (order.advancePayment || 0)}</span></span>
                  </div>

                  {/* Booked info */}
                  <p className="text-[10px] text-muted-foreground mb-2">Booked on {order.date} at {order.time} by {order.staff}</p>

                  {/* Actions */}
                  <div className="flex gap-1.5">
                    <Button size="sm" className="h-8 text-xs flex-1 gradient-primary text-primary-foreground font-semibold"
                      onClick={() => loadFutureOrder(order)}>
                      <ShoppingCart className="h-3 w-3 mr-1" />
                      Load to POS
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs px-3 border-destructive/30 text-destructive hover:bg-destructive/5"
                      onClick={() => { handleOrderStatusUpdate(order.id, "cancelled"); toast.success("Future order cancelled"); }}>
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {/* Create Future Sale Dialog */}
      <Dialog open={showCreateFutureSale} onOpenChange={setShowCreateFutureSale}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-info" />
              Book Future Sale
            </DialogTitle>
          </DialogHeader>

          {cart.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <ShoppingCart className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Cart is Empty</p>
              <p className="text-xs mt-1">Add items to the cart first, then book as future sale</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Cart Summary */}
              <div className="bg-muted/50 rounded-lg p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Cart Items ({cart.length})</p>
                {cart.slice(0, 3).map((item, i) => (
                  <div key={i} className="flex justify-between text-xs py-0.5">
                    <span>{item.qty}x {item.name}</span>
                    <span className="font-medium">Rs.{item.price * item.qty}</span>
                  </div>
                ))}
                {cart.length > 3 && (
                  <p className="text-[10px] text-muted-foreground mt-1">+ {cart.length - 3} more items</p>
                )}
                <div className="border-t mt-2 pt-2 flex justify-between text-sm font-bold">
                  <span>Total</span>
                  <span>Rs.{total}</span>
                </div>
              </div>

              {/* Customer Info */}
              {!selectedCustomer && (
                <div className="bg-warning/10 border border-warning/30 rounded-lg p-2 text-xs text-warning font-medium flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> Please select a customer from the billing panel before booking
                </div>
              )}

              {selectedCustomerData && (
                <div className="flex items-center gap-2 text-sm">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">{selectedCustomerData.name}</span>
                  <span className="text-muted-foreground">•</span>
                  <span className="text-muted-foreground text-xs">{selectedCustomerData.phone}</span>
                </div>
              )}

              {/* Scheduled Date & Time */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-medium">Scheduled Date *</Label>
                  <DatePicker value={futureScheduledDate} onChange={setFutureScheduledDate}
                    min={new Date().toISOString().split("T")[0]}
                    className="mt-1 h-9 text-sm" />
                </div>
                <div>
                  <Label className="text-xs font-medium">Scheduled Time *</Label>
                  <TimePicker value={futureScheduledTime} onChange={setFutureScheduledTime}
                    className="mt-1 h-9 text-sm" />
                </div>
              </div>

              {/* Notes */}
              <div>
                <Label className="text-xs font-medium">Notes / Event Details</Label>
                <Input placeholder="e.g., Iftari program for 20 people, Birthday celebration..."
                  value={futureNotes} onChange={e => setFutureNotes(e.target.value)}
                  className="mt-1 h-9 text-sm" />
              </div>

              {/* Advance Payment */}
              <div className="space-y-2">
                <Label className="text-xs font-medium">Advance Payment</Label>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Input type="number" placeholder="Amount (Rs.)" value={futureAdvancePayment || ""} onChange={e => setFutureAdvancePayment(Math.min(Number(e.target.value), total))}
                      className="h-9 text-sm" min={0} max={total} />
                  </div>
                  <div>
                    <Select value={futureAdvanceMethod} onValueChange={setFutureAdvanceMethod}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(effectiveSettings?.paymentMethods ?? ["Cash", "Credit Card", "Account", "JazzCash", "EasyPaisa"]).map(pm => (
                          <SelectItem key={pm} value={pm}>{pm}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {futureAdvancePayment > 0 && (
                  <div className="bg-success/10 border border-success/20 rounded-lg px-3 py-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Advance ({futureAdvanceMethod}):</span>
                      <span className="font-bold text-success">Rs. {futureAdvancePayment.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between mt-0.5">
                      <span className="text-muted-foreground">Remaining:</span>
                      <span className="font-bold text-foreground">Rs. {(total - futureAdvancePayment).toLocaleString()}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowCreateFutureSale(false)}>Cancel</Button>
            {cart.length > 0 && (
              <Button className="gradient-primary text-primary-foreground" onClick={handleCreateFutureSale}>
                <CalendarClock className="h-4 w-4 mr-1.5" />
                Book Future Sale
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Low Stock Sheet */}
      <Sheet open={showLowStock} onOpenChange={(open) => {
        setShowLowStock(open);
        if (!open) {
          setStockSearch("");
          setStockStatusFilter("all");
        }
      }}>
        <SheetContent side="right" className="w-full sm:max-w-none sm:w-[480px] md:w-[520px] p-0 flex flex-col bg-background/95 backdrop-blur-md">
          {/* Sheet Header */}
          <div className="p-5 border-b border-border/70 bg-muted/40 space-y-3.5">
            <div className="flex items-start justify-between gap-3 pr-6">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-destructive/15 border border-destructive/30 flex items-center justify-center text-destructive shadow-xs shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-bold text-lg text-foreground tracking-tight flex items-center gap-2">
                    Stock & Portions Alert
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Live kitchen inventory & portion restrictions
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Status Pill Bar */}
            <div className="flex items-center gap-2 flex-wrap pt-0.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-destructive/10 text-destructive border border-destructive/25 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-destructive animate-pulse" />
                <span>{foodOutOfStockCount + ingOutOfStockCount} Out of Stock</span>
              </div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-warning/10 text-warning border border-warning/25 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-warning" />
                <span>{foodLowStockCount + ingLowStockCount} Low Stock</span>
              </div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-medium bg-muted/60 text-muted-foreground border border-border/50 ml-auto">
                <Package className="h-3 w-3" />
                <span>{lowStockFoodItems.length + ingredientAlerts.length} Total</span>
              </div>
            </div>
          </div>

          <Tabs defaultValue="food" className="flex-1 flex flex-col overflow-hidden">
            {/* Tabs + Search & Filters */}
            <div className="p-3.5 border-b border-border/60 bg-muted/20 space-y-2.5">
              {/* Tab Selector */}
              <TabsList className="grid w-full grid-cols-2 p-1 bg-muted/70 rounded-xl h-10">
                <TabsTrigger value="food" className="text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:shadow-xs">
                  <UtensilsCrossed className="h-3.5 w-3.5 text-primary" />
                  <span>Food Items</span>
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-bold rounded-full ml-0.5">
                    {lowStockFoodItems.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="ingredients" className="text-xs font-bold gap-2 rounded-lg data-[state=active]:bg-background data-[state=active]:shadow-xs">
                  <Package className="h-3.5 w-3.5 text-info" />
                  <span>Ingredients</span>
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-bold rounded-full ml-0.5">
                    {ingredientAlerts.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>

              {/* Search Bar + Filter Pills */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Search alert items..."
                    className="h-8 pl-8 pr-7 text-xs rounded-lg bg-background/80 border-border/60 focus:bg-background"
                  />
                  {stockSearch && (
                    <button
                      onClick={() => setStockSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* Filter Toggles */}
                <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded-lg border border-border/50 shrink-0">
                  <button
                    type="button"
                    onClick={() => setStockStatusFilter("all")}
                    className={cn(
                      "px-2 py-1 text-[10px] font-bold rounded-md transition-all",
                      stockStatusFilter === "all"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockStatusFilter("out")}
                    className={cn(
                      "px-2 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1",
                      stockStatusFilter === "out"
                        ? "bg-destructive text-destructive-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-destructive"
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
                    Out
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockStatusFilter("low")}
                    className={cn(
                      "px-2 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1",
                      stockStatusFilter === "low"
                        ? "bg-warning text-warning-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-warning"
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                    Low
                  </button>
                </div>
              </div>
            </div>

            {/* Food Items Tab */}
            <TabsContent value="food" className="flex-1 p-4 space-y-2.5 overflow-y-auto m-0 focus-visible:outline-none">
              {lowStockFoodItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
                  <div className="h-14 w-14 rounded-3xl bg-success/10 border border-success/25 flex items-center justify-center text-success shadow-inner">
                    <CheckCircle2 className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="font-bold text-sm text-foreground">All Food Items Ready</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-[260px]">
                      Every food item on the menu has sufficient raw ingredient inventory in the kitchen.
                    </p>
                  </div>
                </div>
              ) : filteredLowStockFoodItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground space-y-2">
                  <Search className="h-8 w-8 opacity-25" />
                  <p className="text-xs font-semibold">No food items match your filter</p>
                  <p className="text-[11px] opacity-70">Try searching with a different term or filter</p>
                </div>
              ) : (
                filteredLowStockFoodItems.map(item => (
                  <Card
                    key={item.id}
                    className={cn(
                      "p-3.5 rounded-2xl border transition-all duration-150 shadow-2xs space-y-2.5",
                      item.status === 'out_of_stock'
                        ? "border-destructive/30 bg-destructive/[0.03] hover:border-destructive/60 hover:bg-destructive/[0.06]"
                        : "border-warning/30 bg-warning/[0.03] hover:border-warning/60 hover:bg-warning/[0.06]"
                    )}
                  >
                    {/* Top Row: Name + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm text-foreground tracking-tight leading-snug">
                          {item.foodName}
                        </p>
                        {item.sizeName && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-md border border-border/50">
                            <Layers className="h-3 w-3 text-primary/70" />
                            <span>Size: {item.sizeName}</span>
                          </div>
                        )}
                      </div>

                      {/* Status Badge */}
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0",
                          item.status === 'out_of_stock'
                            ? "bg-destructive/15 text-destructive border border-destructive/30"
                            : "bg-warning/15 text-warning border border-warning/30"
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", item.status === 'out_of_stock' ? "bg-destructive animate-pulse" : "bg-warning")} />
                        {item.status === 'out_of_stock' ? 'Out of Stock' : 'Low Stock'}
                      </span>
                    </div>

                    {/* Bottom Row: Available portions + Limiting ingredient */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground text-[11px] font-medium">Available:</span>
                        <span
                          className={cn(
                            "font-mono font-semibold px-2 py-0.5 rounded-lg text-xs whitespace-nowrap",
                            item.status === 'out_of_stock'
                              ? "bg-destructive/15 text-destructive border border-destructive/20"
                              : "bg-warning/15 text-warning border border-warning/20"
                          )}
                        >
                          {item.availableQuantity} {item.availableQuantity === 1 ? 'portion' : 'portions'}
                        </span>
                      </div>

                      {item.limitingIngredient && (
                        <div
                          className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-medium bg-background/80 px-2 py-1 rounded-lg border border-border/60 max-w-[220px] shrink-0"
                          title={`Depleted ingredient: ${item.limitingIngredient}`}
                        >
                          <AlertCircle className={cn("h-3.5 w-3.5 shrink-0", item.status === 'out_of_stock' ? "text-destructive" : "text-warning")} />
                          <span className="truncate">
                            Depleted: <strong className="text-foreground">{item.limitingIngredient}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </Card>
                ))
              )}
            </TabsContent>

            {/* Ingredients Tab */}
            <TabsContent value="ingredients" className="flex-1 p-4 space-y-2.5 overflow-y-auto m-0 focus-visible:outline-none">
              {ingredientAlerts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
                  <div className="h-14 w-14 rounded-3xl bg-success/10 border border-success/25 flex items-center justify-center text-success shadow-inner">
                    <CheckCircle2 className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="font-bold text-sm text-foreground">Raw Stock Sufficient</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-[260px]">
                      All raw ingredients in the kitchen warehouse are above their minimum threshold.
                    </p>
                  </div>
                </div>
              ) : filteredLowStockIngredients.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground space-y-2">
                  <Search className="h-8 w-8 opacity-25" />
                  <p className="text-xs font-semibold">No ingredients match your filter</p>
                  <p className="text-[11px] opacity-70">Try searching with a different term or filter</p>
                </div>
              ) : (
                filteredLowStockIngredients.map((item: any) => {
                  const curr = Number(item.currentStock || 0);
                  const minLvl = Number(item.lowStockLevel || 1);
                  const isOutOfStock = curr <= 0;
                  const ratio = Math.min(100, Math.max(0, (curr / minLvl) * 100));

                  return (
                    <Card
                      key={item.id}
                      className={cn(
                        "p-3.5 rounded-2xl border transition-all duration-150 shadow-2xs space-y-2.5",
                        isOutOfStock
                          ? "border-destructive/30 bg-destructive/[0.03] hover:border-destructive/60 hover:bg-destructive/[0.06]"
                          : "border-warning/30 bg-warning/[0.03] hover:border-warning/60 hover:bg-warning/[0.06]"
                      )}
                    >
                      {/* Top Row: Name + Category & Status Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-sm text-foreground tracking-tight leading-snug">
                            {item.name}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground font-medium">
                            {item.category && (
                              <span className="bg-muted/60 px-2 py-0.5 rounded-md border border-border/50">
                                {item.category}
                              </span>
                            )}
                            <span>·</span>
                            <span>Unit: <strong className="text-foreground">{item.unit || "unit"}</strong></span>
                          </div>
                        </div>

                        {/* Status Badge */}
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0",
                            isOutOfStock
                              ? "bg-destructive/15 text-destructive border border-destructive/30"
                              : "bg-warning/15 text-warning border border-warning/30"
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", isOutOfStock ? "bg-destructive animate-pulse" : "bg-warning")} />
                          {isOutOfStock ? "Out of Stock" : "Low Stock"}
                        </span>
                      </div>

                      {/* Stock Level Numerical Summary */}
                      <div className="grid grid-cols-3 gap-2 bg-background/70 p-2 rounded-xl border border-border/50 text-center">
                        <div>
                          <p className="text-[10px] text-muted-foreground font-medium">Current Stock</p>
                          <p className={cn("text-xs font-mono font-semibold mt-0.5", isOutOfStock ? "text-destructive" : "text-warning")}>
                            {curr} <span className="text-[10px] font-normal text-muted-foreground">{item.unit}</span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground font-medium">Min Level</p>
                          <p className="text-xs font-mono font-bold text-foreground mt-0.5">
                            {minLvl} <span className="text-[10px] font-normal text-muted-foreground">{item.unit}</span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground font-medium">Capacity</p>
                          <p className={cn("text-xs font-mono font-bold mt-0.5", isOutOfStock ? "text-destructive" : "text-warning")}>
                            {Math.round(ratio)}%
                          </p>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-muted/80 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              isOutOfStock ? "bg-destructive" : "bg-warning"
                            )}
                            style={{ width: `${Math.max(2, ratio)}%` }}
                          />
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </TabsContent>
          </Tabs>
        </SheetContent>
      </Sheet>

      {/* Reservation List Sheet (3 Parts: Dine In, Take Away, Delivery) */}
      <Sheet open={showReservations} onOpenChange={setShowReservations}>
        <SheetContent side="right" className="w-full sm:max-w-none sm:w-[600px] md:w-[700px] lg:w-[800px] xl:w-[850px] p-0 flex flex-col">
          <div className="p-4 sm:p-5 border-b bg-card space-y-3 sm:space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-3 pr-8">
              <h2 className="font-bold text-base sm:text-xl flex items-center gap-2.5 text-foreground">
                <BookOpen className="h-6 w-6 shrink-0 text-primary" />
                Reservations & Pre-Orders
              </h2>
              <Badge variant="outline" className="shrink-0 whitespace-nowrap text-xs font-bold px-3 py-1 rounded-xl bg-primary/10 text-primary border-primary/30">
                {todayReservations.length} Total
              </Badge>
            </div>

            {/* 3-Tab Header */}
            <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-muted/80 rounded-2xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPosReservationTab("dine_in")}
                className={cn(
                  "py-2.5 px-2 rounded-xl transition-all text-center flex items-center justify-center gap-1.5 font-bold",
                  posReservationTab === "dine_in"
                    ? "bg-background text-foreground shadow-xs font-semibold ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                )}
              >
                <Utensils className="hidden sm:block h-4 w-4 text-primary" /> Dine In ({todayReservations.filter(r => (!r.orderType || r.orderType === "Dine In") && r.bookingType !== "future_order").length})
              </button>
              <button
                type="button"
                onClick={() => setPosReservationTab("take_away")}
                className={cn(
                  "py-2.5 px-2 rounded-xl transition-all text-center flex items-center justify-center gap-1.5 font-bold",
                  posReservationTab === "take_away"
                    ? "bg-background text-foreground shadow-xs font-semibold ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                )}
              >
                <ShoppingBag className="hidden sm:block h-4 w-4 text-info" /> Take Away ({todayReservations.filter(r => r.orderType === "Take Away").length})
              </button>
              <button
                type="button"
                onClick={() => setPosReservationTab("delivery")}
                className={cn(
                  "py-2.5 px-2 rounded-xl transition-all text-center flex items-center justify-center gap-1.5 font-bold",
                  posReservationTab === "delivery"
                    ? "bg-background text-foreground shadow-xs font-semibold ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                )}
              >
                <Truck className="hidden sm:block h-4 w-4 text-warning" /> Delivery ({todayReservations.filter(r => r.orderType === "Delivery").length})
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto flex-1 bg-background/40">
            {(() => {
              const currentList = todayReservations.filter(res => {
                switch (posReservationTab) {
                  case "dine_in":
                    return (!res.orderType || res.orderType === "Dine In") && res.bookingType !== "future_order";
                  case "take_away":
                    return res.orderType === "Take Away";
                  case "delivery":
                    return res.orderType === "Delivery";
                  default:
                    return true;
                }
              });

              if (currentList.length === 0) {
                return (
                  <div className="text-center py-20 text-muted-foreground">
                    <BookOpen className="h-12 w-12 mx-auto mb-3 opacity-30 text-primary" />
                    <p className="font-bold text-base text-foreground">No {posReservationTab.replace("_", " ")} reservations found</p>
                    <p className="text-xs mt-1">Booked reservations will appear here</p>
                  </div>
                );
              }

              return currentList.map(res => {
                const effStatus = getEffectiveStatus(res);
                const preOrderCount = res.preOrderItems ? res.preOrderItems.length : 0;
                const foodSubtotal = res.subtotal || (res.preOrderItems ? res.preOrderItems.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0) : 0);

                return (
                  <Card
                    key={res.id}
                    className={cn(
                      "p-5 border rounded-2xl transition-all duration-200 hover:shadow-lg space-y-3.5 bg-card",
                      effStatus === "not_arrived" ? "border-l-4 border-l-destructive border-border/80" :
                      effStatus === "confirmed" ? "border-l-4 border-l-info border-border/80" :
                      effStatus === "seated" ? "border-l-4 border-l-success border-border/80" :
                      effStatus === "completed" ? "border-l-4 border-l-muted border-border/80" : "border-l-4 border-l-warning border-border/80"
                    )}
                  >
                    {/* Header line: Customer Name & Phone, Status Badge */}
                    <div className="flex items-start justify-between gap-2 border-b border-border/40 pb-3">
                      <div>
                        <h3 className="font-semibold text-base text-foreground flex items-center gap-2">
                          <User className="h-4 w-4 text-primary" />
                          {res.customerName}
                        </h3>
                        {res.customerPhone && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1 font-medium">
                            <Phone className="h-3 w-3" /> {res.customerPhone}
                          </p>
                        )}
                      </div>
                      <Badge variant="outline" className={cn("text-xs font-semibold capitalize px-3 py-1 rounded-xl border flex items-center gap-1 shrink-0",
                        effStatus === "not_arrived" ? "bg-destructive/15 text-destructive border-destructive/30" :
                        effStatus === "confirmed" ? "bg-info/10 text-info border-info/30" :
                        effStatus === "seated" ? "bg-success/10 text-success border-success/30" :
                        effStatus === "completed" ? "bg-muted text-muted-foreground border-border" : "bg-warning/10 text-warning border-warning/30"
                      )}>
                        {effStatus === "not_arrived" ? <AlertCircle className="h-3.5 w-3.5" /> :
                         effStatus === "confirmed" ? <CheckCircle2 className="h-3.5 w-3.5" /> :
                         effStatus === "seated" ? <Utensils className="h-3.5 w-3.5" /> :
                         effStatus === "completed" ? <Check className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                        {effStatus === "not_arrived" ? "Not Arrived" : effStatus}
                      </Badge>
                    </div>

                    {/* Info Pills Grid: Date, Time */}
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="bg-muted/50 p-2.5 rounded-xl border border-border/40 flex items-center gap-2.5">
                        <Calendar className="h-4 w-4 text-primary shrink-0" />
                        <div>
                          <span className="text-[10px] text-muted-foreground block font-semibold uppercase">Date</span>
                          <span className="font-bold text-foreground">{res.date}</span>
                        </div>
                      </div>
                      <div className="bg-muted/50 p-2.5 rounded-xl border border-border/40 flex items-center gap-2.5">
                        <Timer className="h-4 w-4 text-primary shrink-0" />
                        <div>
                          <span className="text-[10px] text-muted-foreground block font-semibold uppercase">Time</span>
                          <span className="font-bold text-foreground">{res.time}</span>
                        </div>
                      </div>
                    </div>

                    {posReservationTab === "dine_in" && (
                      <div className="bg-muted/50 p-3 rounded-xl border border-border/40 flex items-center justify-between text-xs font-semibold">
                        <span className="flex items-center gap-1.5 text-foreground">
                          <Utensils className="h-4 w-4 text-primary" />
                          Table: <strong className="text-primary font-semibold">{res.tableNumber ? `Table ${res.tableNumber}` : "Unassigned"}</strong>
                        </span>
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <Users className="h-3.5 w-3.5" /> {res.guestCount} Pax
                        </span>
                      </div>
                    )}

                    {posReservationTab === "delivery" && res.deliveryAddress && (
                      <div className="bg-muted/50 p-3 rounded-xl border border-border/40 text-xs text-muted-foreground space-y-1">
                        <span className="font-bold text-foreground flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-primary" /> Delivery Address:
                        </span>
                        <p className="text-foreground pl-5 font-medium">{res.deliveryAddress}</p>
                      </div>
                    )}

                    {/* Pre-Order Food Items Summary */}
                    {preOrderCount > 0 && (
                      <div className="bg-primary/5 border border-primary/20 rounded-2xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between font-bold text-xs">
                          <span className="flex items-center gap-1.5 text-foreground">
                            <Utensils className="h-4 w-4 text-primary" /> Pre-Order Food ({preOrderCount} items)
                          </span>
                          <span className="text-primary font-semibold text-sm">{effectiveSettings.currency} {foodSubtotal.toLocaleString()}</span>
                        </div>
                        <div className="text-xs text-muted-foreground space-y-1 max-h-32 overflow-y-auto divide-y divide-border/30 pt-1">
                          {res.preOrderItems?.map((item, idx) => (
                            <div key={idx} className="flex justify-between pt-1 font-medium">
                              <span>{item.qty}x {item.name}</span>
                              <span className="font-mono font-bold text-foreground">{effectiveSettings.currency} {(item.price * item.qty).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Advance Deposit Badge */}
                    {res.advancePaid && Number(res.advancePaid) > 0 ? (
                      <div className="flex items-center justify-between bg-success/10 border border-success/30 text-success p-3 rounded-xl font-bold text-xs">
                        <span className="flex items-center gap-1.5">
                          <Check className="h-4 w-4 text-success" /> Advance Deposit Paid
                        </span>
                        <span className="font-semibold text-sm">{effectiveSettings.currency} {Number(res.advancePaid).toLocaleString()}</span>
                      </div>
                    ) : null}

                    {/* Action Button for Take Away & Delivery */}
                    {(posReservationTab === "take_away" || posReservationTab === "delivery") && (
                      <Button
                        type="button"
                        onClick={() => loadReservationToPOSCart(res)}
                        className="w-full h-11 text-xs sm:text-sm gradient-primary text-primary-foreground font-semibold rounded-xl flex items-center justify-center gap-2 shadow-md hover:scale-[1.01] active:scale-[0.99] transition-all"
                      >
                        <ShoppingCart className="h-4 w-4" /> Load Order into POS Cart
                      </Button>
                    )}
                  </Card>
                );
              });
            })()}
          </div>
        </SheetContent>
      </Sheet>

      {/* Customer History Dialog */}
      <Dialog open={showCustomerHistory} onOpenChange={setShowCustomerHistory}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" />Customer History</DialogTitle>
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
                    <span className="text-xs text-muted-foreground">{customerHistory.phone}</span>
                    {(customerHistory as any).customerType === "corporate" && <Badge className="text-[9px] bg-info/10 text-info">Corporate</Badge>}
                    {(customerHistory as any).customerType === "vip" && <Badge className="text-[9px] bg-warning/10 text-warning">VIP</Badge>}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <Card className="p-2.5 text-center">
                  <p className="text-lg font-bold text-primary">{customerHistory.orderCount}</p>
                  <p className="text-[10px] text-muted-foreground">Total Visits</p>
                </Card>
                <Card className="p-2.5 text-center">
                  <p className="text-lg font-bold">{effectiveSettings.currency} {customerHistory.totalSpent.toLocaleString()}</p>
                  <p className="text-[10px] text-muted-foreground">Total Spent</p>
                </Card>
                <Card className="p-2.5 text-center">
                  <p className="text-lg font-bold">{effectiveSettings.currency} {customerHistory.avgBill.toLocaleString()}</p>
                  <p className="text-[10px] text-muted-foreground">Avg Bill</p>
                </Card>
              </div>
              {customerHistory.topItems.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Favorite Items</p>
                  <div className="flex flex-wrap gap-1.5">
                    {customerHistory.topItems.map(([name, qty]) => (
                      <Badge key={name} variant="secondary" className="text-[10px]">{name} ({qty}x)</Badge>
                    ))}
                  </div>
                </div>
              )}
              {customerHistory.recentOrders.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Recent Orders</p>
                  <div className="space-y-1.5">
                    {customerHistory.recentOrders.map(o => (
                      <div key={o.id} className="flex items-center justify-between text-xs bg-muted/50 rounded-lg px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{o.orderNumber}</span>
                          <Badge variant="outline" className="text-[9px]">{o.type}</Badge>
                          <span className="text-muted-foreground">{o.date}</span>
                        </div>
                        <span className="font-bold">{effectiveSettings.currency} {o.total.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[10px] text-muted-foreground">Last visit: {customerHistory.lastVisit}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-8">No customer selected</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCustomerHistory(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quotation Print Dialog */}
      <Dialog open={showQuotation} onOpenChange={setShowQuotation}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Quotation Preview</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="text-center space-y-1">
              <Flame className="h-6 w-6 mx-auto text-primary" />
              <p className="font-bold text-primary">{effectiveSettings.restaurantName || "OVENISTO"}</p>
              <p className="text-xs text-muted-foreground">{effectiveSettings.address} — {effectiveSettings.phone}</p>
              <p className="text-xs font-semibold uppercase tracking-wider mt-2 bg-muted/60 py-1 rounded">QUOTATION</p>
            </div>
            <Separator />
            <div className="text-xs space-y-1">
              <p>Date: {new Date().toLocaleDateString()}</p>
              <p>Customer: <strong>{selectedCustomerData?.name || "Walk-in"}</strong></p>
              {selectedCustomerData?.phone && <p>Phone: {selectedCustomerData.phone}</p>}
            </div>
            <Table>
              <TableHeader><TableRow><TableHead className="text-xs">Item</TableHead><TableHead className="text-xs text-center">Qty</TableHead><TableHead className="text-xs text-right">Price</TableHead><TableHead className="text-xs text-right">Total</TableHead></TableRow></TableHeader>
              <TableBody>{cartDisplayRows.map((row) => {
                if (row.kind === "deal") {
                  const gross = row.items.reduce((s, i) => s + i.price * i.qty, 0);
                  const discount = row.items.reduce((s, i) => s + i.discount, 0);
                  return (
                    <TableRow key={row.dealLineId}>
                      <TableCell className="text-xs">
                        <span className="font-semibold text-primary">{row.dealName}</span>
                        <p className="text-muted-foreground">{row.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
                      </TableCell>
                      <TableCell className="text-xs text-center">—</TableCell>
                      <TableCell className="text-xs text-right">—</TableCell>
                      <TableCell className="text-xs text-right">{effectiveSettings.currency} {(gross - discount).toLocaleString()}</TableCell>
                    </TableRow>
                  );
                }
                const c = row.item;
                return <TableRow key={c.id}><TableCell className="text-xs">{c.name}</TableCell><TableCell className="text-xs text-center">{c.qty}</TableCell><TableCell className="text-xs text-right">{effectiveSettings.currency} {c.price}</TableCell><TableCell className="text-xs text-right">{effectiveSettings.currency} {((c.price * c.qty) - c.discount).toLocaleString()}</TableCell></TableRow>;
              })}</TableBody>
            </Table>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span>Subtotal</span><span>{effectiveSettings.currency} {itemsSubtotal.toLocaleString()}</span></div>
              {orderDiscount > 0 && <div className="flex justify-between"><span>Discount</span><span className="text-destructive">-{effectiveSettings.currency} {orderDiscount.toLocaleString()}</span></div>}
              {dealDiscount > 0 && dealPreview && <div className="flex justify-between"><span className="truncate pr-2">{dealPreview.code ? `${dealPreview.dealName} (${dealPreview.code})` : dealPreview.dealName}</span><span className="text-success shrink-0">-{effectiveSettings.currency} {dealDiscount.toLocaleString()}</span></div>}
              {pointsDiscount > 0 && <div className="flex justify-between"><span>{usedPoints.toLocaleString()} points</span><span className="text-success shrink-0">-{effectiveSettings.currency} {pointsDiscount.toLocaleString()}</span></div>}
              <div className="flex justify-between"><span>Tax ({Math.round(taxRate * 100)}%)</span><span>{effectiveSettings.currency} {tax.toLocaleString()}</span></div>
              <Separator />
              <div className="flex justify-between font-bold text-sm"><span>Gross Estimated Total</span><span>{effectiveSettings.currency} {total.toLocaleString()}</span></div>
              {loadedAdvancePayment > 0 && (
                <>
                  <div className="flex justify-between text-success font-semibold"><span>Advance Deposit ({loadedAdvanceMethod})</span><span>-{effectiveSettings.currency} {loadedAdvancePayment.toLocaleString()}</span></div>
                  <Separator />
                  <div className="flex justify-between font-semibold text-base"><span>Net Estimated Payable</span><span className="text-primary">{effectiveSettings.currency} {netPayable.toLocaleString()}</span></div>
                </>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground text-center italic mt-2">This is a quotation only. Prices may vary. Valid for 24 hours.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowQuotation(false)}>Close</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" />Print Quotation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {navOpen && <NavDrawer open onOpenChange={setNavOpen} />}

      {/* Register Open Dialog */}
      <Dialog open={showRegisterOpen && !activeShift} onOpenChange={setShowRegisterOpen}>
        <DialogContent className="max-w-md" onPointerDownOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Banknote className="h-5 w-5 text-primary" />Open Cash Register</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>Cashier</Label>
              <Input value={user?.name || "Admin"} disabled className="mt-1" />
            </div>
            <div>
              <Label>Opening Cash (Rs.)</Label>
              <Input type="number" value={openingCashInput} onChange={e => setOpeningCashInput(e.target.value)} placeholder="Enter opening cash amount" className="mt-1" min="0" />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" className="text-destructive hover:text-destructive hover:bg-destructive/10 motion-safe:transition-transform motion-safe:active:scale-95" onClick={logout}><LogOut className="h-4 w-4 mr-2" />Logout</Button>
            <Button variant="outline" asChild><Link to={exitPath}>Cancel & Exit</Link></Button>
            <Button className="gradient-primary text-primary-foreground" disabled={!openingCashInput} onClick={async () => {
              try {
                const shift = await shiftService.openShift({ openingCash: Number(openingCashInput) });
                setActiveShift(shift);
                setShowRegisterOpen(false);
                toast.success(`Register opened — shift ${shift.shiftNumber}`);
              } catch (err: any) {
                // Opening a register can't be queued offline like an order — it needs a
                // server-assigned shift number and a real opening-cash record — so this is a
                // genuine dead end until connectivity returns. Say so plainly instead of
                // surfacing the raw "Failed to fetch" browser error.
                if (!isOnline() || !(err instanceof ApiError)) {
                  toast.error("You're offline — connect to the internet to open the register");
                } else {
                  toast.error(err?.message || "Failed to open register");
                }
              }
            }}>Open Register</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cash Held Dialog — my own uncleared collections, settled via Cash Hub by a manager */}
      <Dialog open={showCashHeldDialog} onOpenChange={setShowCashHeldDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-success">
              <Wallet className="h-5 w-5" />
              My Collection & Active Balance
            </DialogTitle>
            <DialogDescription>
              Active POS counter sales collected under your account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Total Card */}
            <div className="p-4 rounded-xl bg-success/10 border border-success/20 text-center">
              <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold block">Total Expected Collection</span>
              <span className="text-2xl font-bold text-success font-mono">
                {effectiveSettings.currency} {(myActiveCash?.totalExpected || 0).toLocaleString()}
              </span>
            </div>

            {/* Sales Breakdown */}
            <div className="flex flex-wrap gap-2 text-center text-xs justify-center">
              {(effectiveSettings?.paymentMethods && effectiveSettings.paymentMethods.length > 0 ? effectiveSettings.paymentMethods : ['Cash', 'Credit Card', 'Account', 'JazzCash', 'EasyPaisa']).map((m) => {
                const val = myActiveCash?.byMethod?.[m] ?? (m.toLowerCase() === 'cash' ? (myActiveCash?.expectedCash || 0) : m.toLowerCase().includes('card') ? (myActiveCash?.expectedCard || 0) : 0);
                return (
                  <div key={m} className="p-2 rounded-lg bg-card border border-border flex-1 min-w-[75px]">
                    <span className="text-muted-foreground block text-[10px] uppercase truncate">{m}</span>
                    <span className="font-bold text-foreground font-mono">{effectiveSettings.currency} {val.toLocaleString()}</span>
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
                          <span className="font-bold font-mono">#{ord.orderNo || ord.orderNumber || ord.id?.slice(-6)}</span>
                          {ord.channel && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 font-semibold border-success/30 text-success">
                              {ord.channel}
                            </Badge>
                          )}
                        </div>
                        <span className="text-muted-foreground">({ord.paymentMethod || 'Cash'})</span>
                      </div>
                      <span className="font-bold font-mono text-success shrink-0">
                        {effectiveSettings.currency} {(Number(ord.staffAmount ?? ord.total ?? 0)).toLocaleString()}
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
            <Button variant="outline" onClick={() => setShowCashHeldDialog(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Register Close Dialog */}
      <Dialog open={showRegisterClose} onOpenChange={setShowRegisterClose}>
        <DialogContent className="max-w-[95vw] sm:max-w-4xl lg:max-w-5xl xl:max-w-6xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 lg:p-8">
          <DialogHeader className="border-b border-border/60 pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <DialogTitle className="flex items-center gap-2.5 pr-6 text-left text-base sm:text-2xl font-bold tracking-tight text-foreground">
                <div className="h-10 w-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 shadow-sm">
                  <Banknote className="h-5 w-5" />
                </div>
                <div>
                  <span>Close Cash Register & Shift Reconciliation</span>
                  <p className="text-xs font-normal text-muted-foreground mt-0.5">Review shift sales, count physical drawer cash, and reconcile differences.</p>
                </div>
              </DialogTitle>
              {activeShift && (
                <Badge variant="outline" className="self-start sm:self-auto text-xs font-bold px-3 py-1.5 bg-primary/10 text-primary border-primary/30 rounded-xl flex items-center gap-1.5 shadow-sm shrink-0">
                  <Clock className="h-3.5 w-3.5" />
                  Shift #{activeShift.shiftNumber}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs text-muted-foreground mt-2 flex items-center gap-2">
              <User className="h-3.5 w-3.5 text-primary" />
              Opened by <strong className="text-foreground">{activeShift?.cashierName || user?.name || "Cashier"}</strong> at {activeShift?.openedAt ? new Date(activeShift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "—"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-3 text-sm">
            {/* Top Key Metrics Grid (2 Cards for Opening & Expected Closing Cash) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card className="p-4 sm:p-5 bg-muted/30 border-border/70 rounded-2xl shadow-sm hover:border-primary/30 transition-colors flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Opening Cash</span>
                  <div className="h-8 w-8 rounded-xl bg-muted/60 border border-border/60 flex items-center justify-center text-muted-foreground">
                    <Banknote className="h-4 w-4" />
                  </div>
                </div>
                <p className="font-bold text-2xl sm:text-3xl text-foreground mt-3 font-mono">
                  {effectiveSettings.currency} {Math.round(activeShift?.openingCash || 0).toLocaleString()}
                </p>
              </Card>

              <Card className="p-4 sm:p-5 bg-success/10 border-success/30 rounded-2xl shadow-sm hover:border-success/50 transition-colors flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-success uppercase tracking-wider">Expected Closing Cash</span>
                  <div className="h-8 w-8 rounded-xl bg-success/20 border border-success/40 flex items-center justify-center text-success">
                    <Wallet className="h-4 w-4" />
                  </div>
                </div>
                <p className="font-bold text-2xl sm:text-3xl text-success mt-3 font-mono">
                  {effectiveSettings.currency} {Math.round((activeShift?.openingCash || 0) + shiftSales.pos.cash).toLocaleString()}
                </p>
              </Card>
            </div>

            {/* HERO RECONCILIATION CARD (PHYSICAL DRAWER COUNT & VARIANCE) */}
            <div className="bg-success/5 rounded-3xl p-5 border border-success/30 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border/50 pb-3">
                <h3 className="font-bold text-sm flex items-center gap-2 text-foreground uppercase tracking-wide">
                  <Coins className="h-4 w-4 text-success" />
                  Physical Cash Drawer Count & Reconciliation
                </h3>
                <Badge variant="outline" className="text-xs font-bold bg-success/10 text-success border-success/30 px-2.5 py-0.5 rounded-lg">
                  Drawer Audit
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                    <Banknote className="h-4 w-4 text-success" />
                    Actual Physical Cash in Drawer ({effectiveSettings.currency}) *
                  </Label>
                  <Input
                    type="number"
                    value={closingCashInput}
                    onChange={e => setClosingCashInput(e.target.value)}
                    placeholder="Count and enter physical cash..."
                    className="h-12 text-lg font-bold font-mono rounded-xl border-success/40 focus:border-success bg-background"
                    min="0"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                    <StickyNote className="h-4 w-4 text-muted-foreground" />
                    Shift Notes / Variance Explanation (Optional)
                  </Label>
                  <Input
                    value={closingNotes}
                    onChange={e => setClosingNotes(e.target.value)}
                    placeholder="Enter any shift notes or reason for drawer variance..."
                    className="h-12 text-xs rounded-xl border-border/80 bg-background"
                  />
                </div>
              </div>

              {/* Difference Calculation Alert */}
              {closingCashInput && (() => {
                const enteredCash = Math.round(Number(closingCashInput) || 0);
                const expectedCash = Math.round((activeShift?.openingCash || 0) + shiftSales.pos.cash);
                const diff = enteredCash - expectedCash;
                return (
                  <div className={cn(
                    "p-4 rounded-2xl text-xs sm:text-sm font-bold flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border shadow-sm transition-all",
                    diff === 0
                      ? "bg-success/15 text-success border-success/40"
                      : diff < 0
                      ? "bg-destructive/15 text-destructive border-destructive/40"
                      : "bg-warning/15 text-warning border-warning/40"
                  )}>
                    <span className="flex items-center gap-2">
                      {diff === 0 && (
                        <>
                          <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                          <span>Cash drawer matches expected amount perfectly!</span>
                        </>
                      )}
                      {diff < 0 && (
                        <>
                          <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
                          <span>Shortage detected in physical cash drawer</span>
                        </>
                      )}
                      {diff > 0 && (
                        <>
                          <AlertCircle className="h-5 w-5 text-warning shrink-0" />
                          <span>Excess cash detected in physical cash drawer</span>
                        </>
                      )}
                    </span>
                    <span className="font-bold text-sm sm:text-base font-mono self-end sm:self-auto">
                      Difference: {effectiveSettings.currency} {diff.toLocaleString()}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* POS COUNTER SALES BREAKDOWN */}
            <div className="space-y-4 bg-card rounded-3xl p-5 border border-border/70 shadow-sm">
              <div className="flex items-center justify-between border-b border-border/50 pb-3">
                <h3 className="font-bold text-sm flex items-center gap-2 text-foreground uppercase tracking-wide">
                  <Flame className="h-4 w-4 text-primary" />
                  POS Counter Sales Breakdown
                </h3>
                <Badge variant="secondary" className="text-xs font-bold px-2.5 py-0.5 rounded-lg">{shiftSales.pos.count} orders</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/50">
                  <span className="text-[11px] text-muted-foreground font-bold block uppercase tracking-wider">Total POS Sales</span>
                  <span className="font-semibold text-base text-foreground font-mono mt-1 block">
                    {effectiveSettings.currency} {Math.round(shiftSales.pos.total).toLocaleString()}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-success/10 border border-success/20">
                  <span className="text-[11px] text-success font-bold block uppercase tracking-wider">POS Cash Sales</span>
                  <span className="font-semibold text-base text-success font-mono mt-1 block">
                    {effectiveSettings.currency} {Math.round(shiftSales.pos.cash).toLocaleString()}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-info/10 border border-info/20">
                  <span className="text-[11px] text-info font-bold block uppercase tracking-wider">POS Online Sales</span>
                  <span className="font-semibold text-base text-info font-mono mt-1 block">
                    {effectiveSettings.currency} {Math.round(shiftSales.pos.nonCash).toLocaleString()}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/50">
                  <span className="text-[11px] text-muted-foreground font-bold block uppercase tracking-wider">Order Volume</span>
                  <span className="font-semibold text-base text-foreground mt-1 block">{shiftSales.pos.count} orders</span>
                </div>
              </div>

              {/* POS Online Payment Methods pills */}
              <div className="pt-1">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <CreditCard className="h-3.5 w-3.5 text-primary" />
                  POS Online Sales by Payment Method
                </p>
                {(() => {
                  const onlineMethods = Object.entries(shiftSales.pos.byMethod).filter(([method]) => {
                    const mLower = method.toLowerCase().trim();
                    const isCash = mLower.includes("cash") && !mLower.includes("jazz") && !mLower.includes("easy") && !mLower.includes("online") && !mLower.includes("card") && !mLower.includes("mobile") && !mLower.includes("paisa");
                    return !isCash;
                  });

                  if (onlineMethods.length === 0) {
                    return (
                      <p className="text-xs text-muted-foreground italic py-1">No online payment methods recorded in this shift.</p>
                    );
                  }

                  return (
                    <div className="flex flex-wrap gap-2.5">
                      {onlineMethods.map(([method, amount]) => {
                        const mLower = method.toLowerCase();
                        return (
                          <div key={method} className="flex items-center gap-2 bg-muted/50 border border-border/70 rounded-2xl px-3.5 py-2 text-xs font-bold shadow-xs">
                            {mLower.includes("card") ? <CreditCard className="h-3.5 w-3.5 text-info" /> : <Smartphone className="h-3.5 w-3.5 text-primary" />}
                            <span className="text-muted-foreground">{method}:</span>
                            <span className="font-semibold text-foreground font-mono">
                              {effectiveSettings.currency} {Math.round(amount).toLocaleString()}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2.5 border-t border-border/60 pt-4 flex-col sm:flex-row">
            <Button variant="outline" className="h-11 text-xs rounded-2xl font-bold border-border/80 hover:bg-muted/60" onClick={() => setShowRegisterClose(false)}>
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Continue Working
            </Button>
            <Button
              className="gradient-primary text-primary-foreground h-11 text-xs sm:text-sm font-semibold rounded-2xl shadow-md hover:shadow-xl transition-all active:scale-95"
              disabled={!closingCashInput || !activeShift}
              onClick={async () => {
                if (!activeShift) return;
                try {
                  await shiftService.closeShift(activeShift.id, {
                    closingCash:      Math.round(Number(closingCashInput)),
                    totalSales:       Math.round(shiftSales.pos.total),
                    totalCashSales:   Math.round(shiftSales.pos.cash),
                    totalCardSales:   Math.round(shiftSales.pos.card || 0),
                    totalOnlineSales: Math.round(shiftSales.pos.online || 0),
                    orderCount:       shiftSales.pos.count,
                    cancelledOrders:  0,
                    totalExpenses:    0,
                    notes:            closingNotes,
                  });
                  toast.success("Cash register closed successfully");
                  window.location.href = exitPath;
                } catch (err: any) {
                  toast.error(err?.message || "Failed to close register");
                }
              }}
            >
              <CheckCircle2 className="h-4 w-4 mr-2" /> Close Register & Exit Shift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Kitchen Display & Notifications Sheet */}
      <Sheet open={showKitchenNotifications} onOpenChange={setShowKitchenNotifications}>
        <SheetContent side="right" className="w-full sm:max-w-none sm:w-[600px] md:w-[700px] lg:w-[800px] xl:w-[850px] p-0 flex flex-col">
          <div className="p-4 sm:p-5 border-b bg-card space-y-3 sm:space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-3 pr-8">
              <h2 className="font-bold text-base sm:text-xl flex items-center gap-2.5 text-foreground">
                <ChefHat className="h-6 w-6 shrink-0 text-primary" />
                Kitchen Display & Status
              </h2>
              <Badge variant="outline" className="shrink-0 whitespace-nowrap text-xs font-bold px-3 py-1 rounded-xl bg-primary/10 text-primary border-primary/30">
                {activeOrdersCount} Active
              </Badge>
            </div>

            {/* Clickable Status Filter Cards — All, Pending, Preparing, Ready */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setPosKitchenTab("all")}
                className={cn(
                  "p-2 sm:p-3 rounded-2xl border text-center transition-all cursor-pointer flex sm:flex-col items-center justify-between sm:justify-center gap-1.5 font-bold",
                  posKitchenTab === "all"
                    ? "bg-primary text-primary-foreground border-primary shadow-md font-semibold ring-2 ring-primary/40 scale-[1.02]"
                    : "bg-muted/40 border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                  <Flame className="h-3.5 w-3.5" /> All
                </div>
                <span className="text-xl font-bold">{activeOrdersCount}</span>
              </button>

              <StatusFilterTile status="pending" label="Pending" icon={Clock} count={ordersByStatus.pending.length} active={posKitchenTab === "pending"} onClick={() => setPosKitchenTab("pending")} />
              <StatusFilterTile status="preparing" label="Preparing" icon={ChefHat} count={ordersByStatus.preparing.length} active={posKitchenTab === "preparing"} onClick={() => setPosKitchenTab("preparing")} />
              <StatusFilterTile status="ready" label="Ready" icon={CheckCircle2} count={ordersByStatus.ready.length} active={posKitchenTab === "ready"} onClick={() => setPosKitchenTab("ready")} />
            </div>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto flex-1 bg-background/40">
            {(() => {
              const listToRender =
                posKitchenTab === "all"
                  ? activeOrders
                  : ordersByStatus[posKitchenTab];

              if (listToRender.length === 0) {
                return (
                  <div className="text-center py-20 text-muted-foreground">
                    <ChefHat className="h-12 w-12 mx-auto mb-3 opacity-30 text-primary" />
                    <p className="font-bold text-base text-foreground">
                      No {posKitchenTab === "all" ? "active kitchen" : posKitchenTab} orders found
                    </p>
                    <p className="text-xs mt-1">Orders sent to kitchen will appear here</p>
                  </div>
                );
              }

              return listToRender.map(order => (
                <Card key={order.id} className={cn(
                  "p-5 border rounded-2xl transition-all duration-200 hover:shadow-lg space-y-3.5 bg-card",
                  "border-l-4 border-border/80",
                  statusTone(order.status === "pending" || order.status === "preparing" ? order.status : "ready").borderL,
                  order.isUrgent && "ring-2 ring-destructive/50"
                )}>
                  <div className="flex justify-between items-start border-b border-border/40 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-base text-foreground">{order.orderNumber}</span>
                      <span className="text-muted-foreground text-xs font-medium">{order.time}</span>
                      {order.isUrgent && (
                        <Badge className="bg-destructive text-destructive-foreground text-[10px] font-bold">
                          <Zap className="h-2.5 w-2.5 mr-0.5" /> URGENT
                        </Badge>
                      )}
                    </div>
                    <Badge variant="outline" className={cn("text-xs font-semibold capitalize px-2.5 py-0.5 rounded-xl flex items-center gap-1",
                      statusTone(order.status === "pending" || order.status === "preparing" ? order.status : "ready").badge
                    )}>
                      {order.status === "pending" ? <Clock className="h-3 w-3" /> :
                       order.status === "preparing" ? <ChefHat className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                      {order.status}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <User className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="font-bold text-foreground truncate">{order.customer}</span>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 text-muted-foreground font-medium">
                      <Phone className="h-3 w-3" />
                      <span>{order.phone || "N/A"}</span>
                    </div>
                  </div>

                  {order.type === "Dine In" && order.tableNumber && (
                    <div className="bg-muted/50 p-2.5 rounded-xl border border-border/40 flex items-center justify-between font-semibold text-xs">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Utensils className="h-4 w-4 text-primary" />
                        Table: <strong className="text-primary font-semibold">Table {order.tableNumber}</strong>
                      </span>
                      <Badge variant="secondary" className="text-[10px]">{order.type}</Badge>
                    </div>
                  )}

                  {order.type === "Delivery" && order.deliveryAddress && (
                    <div className="bg-muted/50 p-2.5 rounded-xl border border-border/40 flex items-center justify-between text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5 truncate">
                        <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="truncate text-foreground font-medium">{order.deliveryAddress}</span>
                      </div>
                      <Badge variant="secondary" className="text-[10px] shrink-0">{order.type}</Badge>
                    </div>
                  )}

                  {/* Kitchen Food Items List */}
                  <div className="bg-muted/40 rounded-xl p-3 border border-border/40 space-y-1.5">
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Kitchen Items</p>
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between items-center text-xs">
                        <span className="text-foreground font-medium">
                          {item.qty}x {item.name}
                        </span>
                        <span className="text-foreground font-bold font-mono">Rs.{(item.price * item.qty).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>

                  {/* Preparation Timer / Countdown */}
                  {(() => {
                    if (order.status === "ready") return null;
                    const rawCookTime = Math.max(...order.items.map((i: any) => i.cookingTime || 0), 0);
                    const cookTime = rawCookTime > 0 ? rawCookTime : 10;

                    if (order.status === "pending") {
                      return (
                        <div className="flex items-center gap-2 bg-warning/10 border border-warning/20 p-2.5 rounded-xl text-xs">
                          <Timer className="h-4 w-4 shrink-0 text-warning" />
                          <span className="font-bold text-warning">
                            Waiting for kitchen · {cookTime} min est.
                          </span>
                        </div>
                      );
                    }

                    const startMs = posPreparingAtMap.current[order.id]
                      ?? ((order as any).updatedAt ? new Date((order as any).updatedAt).getTime() : null)
                      ?? statusClock;
                    const elapsedSec = Math.floor((statusClock - startMs) / 1000);
                    const totalSec = cookTime * 60;
                    const remainSec = Math.max(0, totalSec - elapsedSec);
                    const isOverdue = elapsedSec > totalSec;
                    const mm = String(Math.floor(remainSec / 60)).padStart(2, "0");
                    const ss = String(remainSec % 60).padStart(2, "0");
                    const overMin = Math.floor((elapsedSec - totalSec) / 60);
                    const overSec = (elapsedSec - totalSec) % 60;
                    return (
                      <div className={cn("flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold border",
                        isOverdue ? "bg-destructive/10 border-destructive/30 text-destructive" :
                        remainSec <= 120 ? "bg-warning/10 border-warning/30 text-warning" : "bg-info/10 border-info/30 text-info"
                      )}>
                        <Timer className="h-4 w-4 shrink-0" />
                        <span className="tabular-nums font-mono">
                          {isOverdue
                            ? `Overdue ${overMin}m ${overSec}s`
                            : `${mm}:${ss} remaining`}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Kitchen Status (view-only — progression happens on Kitchen Panel) */}
                  <div className="flex gap-2 pt-1">
                    {order.status === "preparing" && (
                      <div className={cn("w-full flex items-center justify-center gap-1.5 text-xs font-bold py-2 rounded-xl", statusTone("preparing").badge)}>
                        <ChefHat className="h-4 w-4" /> Preparing in Kitchen
                      </div>
                    )}
                    {order.status === "ready" && (
                      <div className={cn("w-full flex items-center justify-center gap-1.5 text-xs font-bold py-2 rounded-xl", statusTone("ready").badge)}>
                        <CheckCircle2 className="h-4 w-4" /> Order Ready from Kitchen
                      </div>
                    )}
                  </div>
                </Card>
              ));
            })()}
          </div>
        </SheetContent>
      </Sheet>

      {/* Order Modification/Cancellation Dialog */}
      <Dialog open={!!showModifyOrder} onOpenChange={(open) => { if (!open) setShowModifyOrder(null); }}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {modifyCancelAction === "cancel" ? (
                <><Ban className="h-5 w-5 text-destructive" />Cancel Order</>
              ) : (
                <><FileText className="h-5 w-5 text-warning" />Modify Order</>
              )}
            </DialogTitle>
          </DialogHeader>
          {(() => {
            const order = allOrdersData.find(o => o.id === showModifyOrder);
            if (!order) return <p className="text-sm text-muted-foreground">Order not found</p>;
            if (modifyCancelAction === "cancel") {
              const paidOnline = isPaidOnline(order);
              return (
                <div className="space-y-3">
                  <div className="text-sm space-y-1">
                    <p>Order: <strong>{order.orderNumber}</strong></p>
                    <p>Customer: <strong>{order.customer}</strong></p>
                    <p>Status: <Badge variant="secondary" className="text-[10px]">{order.status}</Badge></p>
                    <p>Total: <strong>{effectiveSettings.currency} {order.total.toLocaleString()}</strong></p>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Items</Label>
                    {order.items.filter((i: any) => i.status !== "cancelled").map((item: any) => (
                      <div key={item.id} className="flex items-center justify-between text-xs border rounded-md px-2 py-1.5">
                        <span>{item.name} × {item.qty}</span>
                        <Button size="sm" variant={cancelSelectedItemIds.includes(item.id) ? "destructive" : "outline"} className="h-9 text-xs px-3"
                          onClick={() => setCancelSelectedItemIds(prev => prev.includes(item.id) ? prev.filter(id => id !== item.id) : [...prev, item.id])}>
                          {cancelSelectedItemIds.includes(item.id) ? "Selected" : "Cancel Item"}
                        </Button>
                      </div>
                    ))}
                    <Button size="sm" variant="destructive" className="w-full h-7 text-xs" onClick={() => setCancelSelectedItemIds([])}>
                      Cancel Full Order
                    </Button>
                  </div>
                  <div>
                    <Label className="text-xs font-medium">Reason for Cancellation *</Label>
                    <Select value={modifyCancelReason} onValueChange={setModifyCancelReason}>
                      <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue placeholder="Select reason..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Customer changed mind">Customer changed mind</SelectItem>
                        <SelectItem value="Wrong order entered">Wrong order entered</SelectItem>
                        <SelectItem value="Item not available">Item not available</SelectItem>
                        <SelectItem value="Kitchen mistake">Kitchen mistake</SelectItem>
                        <SelectItem value="Missing Item">Missing Item</SelectItem>
                        <SelectItem value="Wrong Item">Wrong Item</SelectItem>
                        <SelectItem value="Packing Error">Packing Error</SelectItem>
                        <SelectItem value="Payment failed">Payment failed</SelectItem>
                        <SelectItem value="Duplicate order">Duplicate order</SelectItem>
                        <SelectItem value="Customer complaint">Customer complaint</SelectItem>
                        <SelectItem value="Other">Other (specify below)</SelectItem>
                      </SelectContent>
                    </Select>
                    {modifyCancelReason === "Other" && (
                      <Input className="mt-2" value={modifyCancelCustomReason} onChange={e => setModifyCancelCustomReason(e.target.value)}
                        placeholder="Enter custom reason..." />
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium">Send Approval Request To *</Label>
                    <Select value={cancelApproverId} onValueChange={setCancelApproverId}>
                      <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue placeholder="Select manager/admin..." /></SelectTrigger>
                      <SelectContent>
                        {apiApprovers.map((m: any) => <SelectItem key={m.id} value={m.id}>{m.name} ({m.role})</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Order will only be cancelled once this person approves the request.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs font-medium">Responsible Person</Label>
                      <Select value={cancelResponsibleUserId} onValueChange={setCancelResponsibleUserId}>
                        <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue placeholder="Select staff (optional)..." /></SelectTrigger>
                        <SelectContent>
                          {apiResponsibleStaff.map((m: any) => <SelectItem key={m.id} value={m.id}>{m.name} ({m.role})</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs font-medium">Penalty ({effectiveSettings.currency})</Label>
                      <Input className="mt-1 h-9 text-sm" type="number" min={0} inputMode="numeric"
                        value={cancelPenaltyAmount || ""} onChange={e => setCancelPenaltyAmount(Math.max(0, parseFloat(e.target.value) || 0))}
                        placeholder="0" />
                    </div>
                  </div>
                  {paidOnline && (
                    <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs font-semibold text-foreground">
                      Paid online ({effectiveSettings.currency} {order.total.toLocaleString()}). Refund it from the Safepay dashboard, then mark it under Refunds due in Live orders.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2 items-end">
                    <div className="bg-muted/50 rounded-lg p-2.5 text-xs">
                      <p className="font-semibold text-muted-foreground uppercase tracking-wider text-[10px]">Refund Amount</p>
                      <p className="text-sm font-bold">
                        {effectiveSettings.currency} {(() => {
                          const activeItems = order.items.filter((i: any) => i.status !== "cancelled");
                          const isFullCancel = cancelSelectedItemIds.length === 0 || cancelSelectedItemIds.length === activeItems.length;
                          return (isFullCancel
                            ? order.total
                            : activeItems.filter((i: any) => cancelSelectedItemIds.includes(i.id)).reduce((s: number, i: any) => s + (i.price * i.qty - i.discount), 0)
                          ).toLocaleString();
                        })()}
                      </p>
                    </div>
                    <div>
                      <Label className="text-xs font-medium">Refund Method</Label>
                      {paidOnline ? (
                        <Select value="safepay" disabled>
                          <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="safepay">Safepay (refund from dashboard)</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Select value={cancelRefundMethod} onValueChange={setCancelRefundMethod}>
                          <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {(effectiveSettings.paymentMethods ?? ["Cash", "Credit Card", "Account", "JazzCash", "EasyPaisa"]).map((pm) => (
                              <SelectItem key={pm} value={pm.toLowerCase()}>{pm}</SelectItem>
                            ))}
                            <SelectItem value="none">None</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  </div>
                  <div className="bg-muted/50 rounded-lg p-2.5 text-xs space-y-1">
                    <p className="font-semibold text-muted-foreground uppercase tracking-wider text-[10px]">Audit Trail</p>
                    <p>Order placed: {order.date} at {order.time}</p>
                    <p>Current status: {order.status}</p>
                    {order.staff && <p>Staff: {order.staff}</p>}
                  </div>
                </div>
              );
            }
            const isSentToKitchen = order.status === "preparing" || order.status === "ready";
            return (
              <div className="space-y-3">
                <div className="text-sm space-y-1">
                  <p>Order: <strong>{order.orderNumber}</strong></p>
                  <p>Customer: <strong>{order.customer}</strong></p>
                  <p>Status: <Badge variant="secondary" className="text-[10px]">{order.status}</Badge></p>
                  <p>Total: <strong>{effectiveSettings.currency} {order.total.toLocaleString()}</strong></p>
                </div>
                {isSentToKitchen && (
                  <div className="bg-warning/10 border border-warning/30 rounded-lg p-2.5 text-xs text-warning font-medium">
                    <AlertTriangle className="h-3.5 w-3.5 inline mr-1" />
                    Order has been sent to kitchen and preparation has started.
                  </div>
                )}
                <div>
                  <Label className="text-xs font-medium">Reason for Modification *</Label>
                  <Select value={modifyCancelReason} onValueChange={setModifyCancelReason}>
                    <SelectTrigger className="mt-1 h-9 text-sm"><SelectValue placeholder="Select reason..." /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Customer requested change">Customer requested change</SelectItem>
                      <SelectItem value="Wrong item added">Wrong item added</SelectItem>
                      <SelectItem value="Quantity change">Quantity change</SelectItem>
                      <SelectItem value="Add extra items">Add extra items</SelectItem>
                      <SelectItem value="Remove item">Remove item</SelectItem>
                      <SelectItem value="Change instructions">Change instructions</SelectItem>
                      <SelectItem value="Other">Other (specify below)</SelectItem>
                    </SelectContent>
                  </Select>
                  {modifyCancelReason === "Other" && (
                    <Input className="mt-2" value={modifyCancelCustomReason} onChange={e => setModifyCancelCustomReason(e.target.value)}
                      placeholder="Enter custom reason..." />
                  )}
                </div>
                <div className="bg-muted/50 rounded-lg p-2.5 text-xs space-y-1">
                  <p className="font-semibold text-muted-foreground uppercase tracking-wider text-[10px]">Audit Trail</p>
                  <p>Order placed: {order.date} at {order.time}</p>
                  <p>Current status: {order.status}</p>
                  {order.staff && <p>Staff: {order.staff}</p>}
                  {(order as any).modificationLog?.map((log: any, i: number) => (
                    <p key={i} className="text-warning">{log.action} — {log.reason} ({log.timestamp})</p>
                  ))}
                </div>
              </div>
            );
          })()}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setShowModifyOrder(null); setModifyCancelReason(""); setModifyCancelCustomReason(""); setCancelSelectedItemIds([]); setCancelApproverId(""); setCancelResponsibleUserId(""); setCancelPenaltyAmount(0); setCancelRefundMethod("cash"); }}>Cancel</Button>
            {modifyCancelAction === "cancel" ? (
              <Button variant="destructive" disabled={cancelSubmitting || !modifyCancelReason || !cancelApproverId || (modifyCancelReason === "Other" && !modifyCancelCustomReason.trim())}
                onClick={() => { const order = allOrdersData.find(o => o.id === showModifyOrder); if (order) handleCancelOrder(order); }}>
                <Ban className="h-4 w-4 mr-1" />{cancelSubmitting ? "Sending..." : "Send for Approval"}
              </Button>
            ) : (
              <Button className="gradient-primary text-primary-foreground" disabled={!modifyCancelReason || (modifyCancelReason === "Other" && !modifyCancelCustomReason.trim())} onClick={() => {
                if (!showModifyOrder) return;
                const finalReason = modifyCancelReason === "Other" ? modifyCancelCustomReason.trim() : modifyCancelReason;
                if (!finalReason) return;
                const order = allOrdersData.find(o => o.id === showModifyOrder);
                if (order) {
                  loadRunningOrder(showModifyOrder);
                }
                toast.success("Order loaded for modification, audit logged");
                setShowModifyOrder(null);
                setModifyCancelReason("");
                setModifyCancelCustomReason("");
              }}>
                <FileText className="h-4 w-4 mr-1" />Modify Order
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Item Notes Dialog */}
      <Dialog open={!!editingNotesId} onOpenChange={(open) => { if (!open) setEditingNotesId(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <StickyNote className="h-5 w-5 text-warning" />
              {tempNotes ? "Edit Note" : "Add Note"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium mb-1">{cart.find(c => c.id === editingNotesId)?.name}</p>
              <p className="text-xs text-muted-foreground">Add special instructions for this item</p>
            </div>
            <Textarea
              value={tempNotes}
              onChange={e => setTempNotes(e.target.value)}
              placeholder="e.g. Extra spicy, No onions, Well done..."
              className="h-24 resize-none"
              autoFocus
            />
            <div className="flex flex-wrap gap-1.5">
              {["Extra Spicy", "No Onions", "Well Done", "Less Salt", "Extra Cheese", "No Mayo"].map(q => (
                <Badge key={q} variant="outline" className="text-[10px] cursor-pointer hover:bg-primary/10 transition-colors"
                  onClick={() => setTempNotes(prev => prev ? `${prev}, ${q}` : q)}>
                  + {q}
                </Badge>
              ))}
            </div>
          </div>
          <DialogFooter className="gap-2">
            {tempNotes && (
              <Button variant="outline" size="sm" className="text-destructive border-destructive/30" onClick={() => {
                if (editingNotesId) { updateItemNotes(editingNotesId, ""); }
                setEditingNotesId(null); setTempNotes("");
              }}>Remove Note</Button>
            )}
            <Button variant="outline" onClick={() => setEditingNotesId(null)}>Cancel</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={() => {
              if (editingNotesId) { updateItemNotes(editingNotesId, tempNotes); }
              setEditingNotesId(null);
            }}>Save Note</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default POS;
