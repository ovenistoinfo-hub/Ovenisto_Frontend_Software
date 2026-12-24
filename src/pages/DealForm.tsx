import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import {
  Tag, Plus, Trash2, ArrowLeft, Loader2, Upload, Sparkles, Package, Check, Layers,
  Calendar, CheckCircle2, Percent, Gift, ShoppingBag,
  Calculator, AlertTriangle, UtensilsCrossed, Truck, Ticket, PiggyBank, MapPin,
  Utensils, ShoppingBasket, Bike, ListPlus, Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getAccessToken } from "@/services/api";
import { dealService, type DealInput, type DealTypeValue, type DealOptionGroupInput } from "@/services/deal.service";
import { menuService } from "@/services/menu.service";
import { outletService } from "@/services/outlet.service";
import { DAY_SHORT, activeDaysLabel } from "@/lib/deals";
import { DatePicker, formatDateLabel } from "@/components/ui/date-picker";
import { TimePicker, formatTimeLabel } from "@/components/ui/time-picker";
import { useAuth } from "@/contexts/AuthContext";
import { DealOutletPicker } from "@/components/deals/DealOutletPicker";
import { DealTierPicker } from "@/components/deals/DealTierPicker";
import { DealLimitsCard } from "@/components/deals/DealLimitsCard";
import { EMPTY_LIMITS, limitsFromDeal, limitsPayload, type DealLimits } from "@/lib/dealLimits";
import { itemDealDiscount } from "@/lib/deals";
import { CategoryVariantPicker, type CategoryVariantPick } from "@/components/deals/CategoryVariantPicker";

/** One item in a Fixed Bundle. `categoryId` is a UI-only filter that narrows the
 *  row's item dropdown — it is never sent to the backend. */
interface ComboItemRow {
  categoryId: string;
  itemId: string;
  variantId: string | null;
  qty: number;
}

/** One selectable choice inside a step group. `categoryId` is a UI-only filter that
 *  narrows the item dropdown — it is never sent to the backend. */
interface OptionChoiceRow {
  categoryId: string;
  itemId: string;
  variantId: string | null;
}

/** An individually-named item in a percentage deal's scope. `categoryId` is a
 *  UI-only filter for the row's item dropdown and is never sent to the backend. */
interface ScopeItemRow {
  categoryId: string;
  itemId: string;
}

/** One row on either side of a Buy X Get Y offer. `categoryId` is a UI-only
 *  filter for the row's item dropdown and is never sent to the backend. */
interface BogoRow {
  categoryId: string;
  itemId: string;
  variantId: string | null;
  qty: number;
}

const emptyBogoRow = (): BogoRow => ({ categoryId: "", itemId: "", variantId: null, qty: 1 });

/** Drops rows the admin left blank and strips the UI-only category filter. */
const toBogoInput = (rows: BogoRow[]) =>
  rows
    .filter((r) => r.itemId)
    .map((r, idx) => ({
      menuItemId: r.itemId,
      variantId: r.variantId,
      qty: Math.max(1, Number(r.qty) || 1),
      displayOrder: idx,
    }));

interface OptionGroupRow {
  id: string;
  label: string;
  maxSelections: number;
  choices: OptionChoiceRow[];
  /** False while the label still tracks the step's contents; set once an admin
   *  types their own wording, which then wins over the derived text. */
  labelEdited: boolean;
}

/** Column widths for the deal item tables. Every format lays its rows out as
 *  Category | Menu Item | Size / Variant | … | delete; the only difference is
 *  whether the row carries a quantity. Defining them once is what stops a
 *  header and its rows drifting apart. */
const ITEM_ROW_GRID = "1fr 1.4fr 0.9fr 78px 78px 84px 36px";
const ITEM_ROW_GRID_NO_QTY = "1fr 1.4fr 0.9fr 78px 78px 36px";
/** The percentage deal's scope table. Same first three columns, then what the
 *  discount does to the price rather than a cost/selling pair. */
const SCOPE_ROW_GRID = "1fr 1.4fr 0.9fr 90px 100px 36px";

/** The two halves of a Buy X Get Y offer. Both render the same row table, so
 *  they are described once here rather than duplicated in the markup. */
const BOGO_SIDES = [
  {
    key: "buy" as const,
    title: "Customer Buys",
    icon: ShoppingBag,
    hint: "Every item listed here has to be bought for the offer to apply",
  },
  {
    key: "get" as const,
    title: "Customer Gets Free",
    icon: Gift,
    hint: "Every item listed here is given away when the offer applies",
  },
];

const PERCENT_PRESETS = [10, 15, 20, 25, 30, 50];

/** Quick-set buttons for the weekday picker. 0 = Sunday … 6 = Saturday. */
const DAY_PRESETS: { label: string; days: number[] }[] = [
  { label: "Every Day", days: [0, 1, 2, 3, 4, 5, 6] },
  { label: "Weekdays", days: [1, 2, 3, 4, 5] },
  { label: "Weekend", days: [0, 6] },
  { label: "Fri–Sun", days: [0, 5, 6] },
];

/** "Rs. 450" when both ends land on the same figure, "Rs. 450 – 900" otherwise.
 *  A percentage deal prices every item in scope separately, so its ladder tiles
 *  carry a range where a Fixed Bundle carries one total. */
const moneyRange = (min: number, max: number) => {
  const lo = Math.round(min);
  const hi = Math.round(max);
  return lo === hi
    ? `Rs.\u00a0${lo.toLocaleString()}`
    : `Rs.\u00a0${lo.toLocaleString()} – ${hi.toLocaleString()}`;
};

const DealForm = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = !!id;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const { data: menuItems = [] } = useQuery({
    queryKey: ["menu-items"],
    queryFn: () => menuService.getMenuItems({ limit: 500 }),
  });
  const { data: foodCategories = [] } = useQuery({
    queryKey: ["menu-categories"],
    queryFn: () => menuService.getCategories(),
  });
  const { data: existingDeal, isLoading: loadingDeal } = useQuery({
    queryKey: ["deal", id],
    queryFn: () => dealService.getDeal(id as string),
    enabled: isEdit,
  });

  const { user } = useAuth();
  const isSuperAdmin = user?.role === "Super Admin";
  const { data: outlets = [] } = useQuery({
    queryKey: ["outlets-deal-picker"],
    queryFn: () => outletService.getOutlets(),
  });

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [calcMode, setCalcMode] = useState<"discount" | "margin">("discount");
  const [priceMode, setPriceMode] = useState<"amount" | "percent">("amount");
  const [percentInput, setPercentInput] = useState<string>("");

  // Form State
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [isCodeManual, setIsCodeManual] = useState(false);
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [dealType, setDealType] = useState<DealTypeValue>("combo");
  const [isActive, setIsActive] = useState(true);

  // Helper to auto-generate clean SKU from deal name
  const generateCodeFromName = (str: string): string => {
    return str
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 16);
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!isCodeManual && !isEdit) {
      setCode(generateCodeFromName(val));
    }
  };

  const handleCodeChange = (val: string) => {
    setCode(val.toUpperCase());
    setIsCodeManual(val.trim().length > 0);
  };

  // Pricing (combo / option_combo)
  const [dealPrice, setDealPrice] = useState<number>(0);
  const [dineInPrice, setDineInPrice] = useState<number | null>(null);
  const [takeAwayPrice, setTakeAwayPrice] = useState<number | null>(null);
  const [deliveryPrice, setDeliveryPrice] = useState<number | null>(null);
  const [foodpandaPrice, setFoodpandaPrice] = useState<number | null>(null);
  // Percent-mode display values for the channel overrides below (Rs. fields stay the source of truth)
  const [dineInPct, setDineInPct] = useState<string>("");
  const [takeAwayPct, setTakeAwayPct] = useState<string>("");
  const [deliveryPct, setDeliveryPct] = useState<string>("");
  const [foodpandaPct, setFoodpandaPct] = useState<string>("");

  // Per-channel discount-% overrides (percentage / buy_x_get_y). Held as the raw
  // typed string so an empty field keeps meaning "use the base figure" — a number
  // state would have to invent 0, which is a real setting ("no discount here").
  const [dineInPercent, setDineInPercent] = useState<string>("");
  const [takeAwayPercent, setTakeAwayPercent] = useState<string>("");
  const [deliveryPercent, setDeliveryPercent] = useState<string>("");
  const [foodpandaPercent, setFoodpandaPercent] = useState<string>("");

  // Fixed Bundle Items
  const [comboRows, setComboRows] = useState<ComboItemRow[]>([]);

  // Customizable Option Groups
  const [optionGroups, setOptionGroups] = useState<OptionGroupRow[]>([]);

  // Percentage
  const [discountPercent, setDiscountPercent] = useState<number>(10);
  /** One row per individually-named item in a percentage deal's scope.
   *  `categoryId` only narrows the row's item dropdown; it is never persisted. */
  const [scopeItemRows, setScopeItemRows] = useState<ScopeItemRow[]>([]);
  const [applicableCategoryIds, setApplicableCategoryIds] = useState<string[]>([]);

  // Buy X Get Y
  // Both sides hold any number of items, so "Buy 1 Pizza + 1 Pasta, get 1 Drink
  // + 1 Fries free" is one deal. Each side is independently "Fixed" (a flat,
  // all-required item list — buyRows/getRows below, each row pins a size) or
  // "Customizable" (an option set the customer chooses from — buyGroups/
  // getGroups, the same shape Choice Steps uses). Buy can be Fixed while Get
  // is Customizable, or any other combination.
  const [buyMode, setBuyMode] = useState<"fixed" | "customizable">("fixed");
  const [getMode, setGetMode] = useState<"fixed" | "customizable">("fixed");
  const [buyRows, setBuyRows] = useState<BogoRow[]>([emptyBogoRow()]);
  const [getRows, setGetRows] = useState<BogoRow[]>([emptyBogoRow()]);
  const [buyGroups, setBuyGroups] = useState<OptionGroupRow[]>([]);
  const [getGroups, setGetGroups] = useState<OptionGroupRow[]>([]);
  // UI-only category filters narrowing the two item dropdowns; never persisted.

  // Promo Code / Minimum Spend — the only two formats with no items/bundle:
  // they discount the whole order total instead. dealType itself now carries
  // which of the two this is; `code` (declared above) is required for a Promo
  // Code and unused for a Minimum Spend deal.
  const [minSpend, setMinSpend] = useState<string>("");
  // A Promo Code is flat-only by product decision; a Minimum Spend deal picks.
  const [orderDiscountValueMode, setOrderDiscountValueMode] = useState<"flat" | "percent">("flat");
  const [flatDiscountAmount, setFlatDiscountAmount] = useState<string>("");
  const [orderDiscountPercent, setOrderDiscountPercent] = useState<string>("");

  // Channel availability — every deal type. Default on, so an existing deal
  // (which has no explicit value until saved again) reads as available
  // everywhere, matching the server's own default(true).
  const [availableDineIn, setAvailableDineIn] = useState(true);
  const [availableTakeaway, setAvailableTakeaway] = useState(true);
  const [availableDelivery, setAvailableDelivery] = useState(true);

  // Outlet targeting — [] = all branches (chain-wide). Only Super Admin can
  // edit this; every other role is locked server-side to their own outlet
  // regardless of what this state holds (see handleSave).
  const [outletIds, setOutletIds] = useState<string[]>([]);
  // Loyalty tiers allowed to use this deal — [] = everyone.
  const [tiers, setTiers] = useState<string[]>([]);
  const [limits, setLimits] = useState<DealLimits>(EMPTY_LIMITS);

  // Category bulk picker — one shared picker, opened against whichever
  // target row-list is currently active.
  const [categoryPickerTarget, setCategoryPickerTarget] = useState<
    null | "combo" | "scope" | { kind: "optionGroup"; groupId: string } | { kind: "bogo"; side: "buy" | "get"; groupId: string }
  >(null);

  // Validity & Schedule
  const todayStr = new Date().toISOString().split("T")[0];
  const [validFrom, setValidFrom] = useState(todayStr);
  const [validTo, setValidTo] = useState("");
  const [alwaysActive, setAlwaysActive] = useState(true);
  // 0 = Sunday … 6 = Saturday. The form always shows an explicit selection —
  // all seven ticked reads as "every day" far better than nothing ticked — and
  // the payload collapses that back to [] on the way out.
  const [activeDays, setActiveDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [hasTimeRestriction, setHasTimeRestriction] = useState(false);
  const [startTime, setStartTime] = useState("12:00");
  const [endTime, setEndTime] = useState("23:59");

  // True once the form holds what it will start from: the defaults when adding,
  // the loaded deal when editing. Until then there is nothing to compare against.
  const [formReady, setFormReady] = useState(!isEdit);

  // Load existing deal when editing
  useEffect(() => {
    if (!isEdit) return;
    if (loadingDeal) return;
    if (!existingDeal) {
      toast.error("Deal not found");
      navigate("/deals");
      return;
    }

    setName(existingDeal.name || "");
    setCode(existingDeal.code || "");
    setIsCodeManual(Boolean(existingDeal.code));
    setDescription(existingDeal.description || "");
    setImageUrl(existingDeal.image || "");
    setDealType(existingDeal.type);
    setIsActive(existingDeal.isActive ?? true);

    setDealPrice(existingDeal.price || 0);
    setDineInPrice(existingDeal.dineInPrice ?? null);
    setTakeAwayPrice(existingDeal.takeAwayPrice ?? null);
    setDeliveryPrice(existingDeal.deliveryPrice ?? null);
    setFoodpandaPrice(existingDeal.foodpandaPrice ?? null);
    setActiveDays(
      existingDeal.activeDays && existingDeal.activeDays.length > 0
        ? [...existingDeal.activeDays].sort((a, b) => a - b)
        : [0, 1, 2, 3, 4, 5, 6]
    );
    setDineInPercent(existingDeal.dineInPercent != null ? String(existingDeal.dineInPercent) : "");
    setTakeAwayPercent(existingDeal.takeAwayPercent != null ? String(existingDeal.takeAwayPercent) : "");
    setDeliveryPercent(existingDeal.deliveryPercent != null ? String(existingDeal.deliveryPercent) : "");
    setFoodpandaPercent(existingDeal.foodpandaPercent != null ? String(existingDeal.foodpandaPercent) : "");

    if (existingDeal.components && existingDeal.components.length > 0) {
      setComboRows(
        existingDeal.components.map((c) => ({
          categoryId: "",
          itemId: c.menuItemId,
          variantId: c.variantId,
          qty: c.qty,
        }))
      );
    }

    // optionGroups carries option_combo's own groups (bogoSide null) AND any
    // buy_x_get_y side put in "Customizable" mode (bogoSide BUY/GET) — split
    // by that tag into the three separate edit states.
    const toGroupRow = (g: (typeof existingDeal.optionGroups)[number]): OptionGroupRow => ({
      id: g.id,
      label: g.label,
      maxSelections: g.maxSelections,
      // A saved deal's wording is the admin's — keep it verbatim rather than
      // re-deriving over it.
      labelEdited: true,
      // categoryId stays empty here — for a row that already has an item, the
      // category shown is derived from that item at render time, so this never
      // races the menuItems query.
      choices: g.options.map((o) => ({
        categoryId: "",
        itemId: o.menuItemId,
        variantId: o.variantId,
      })),
    });
    const allGroups = existingDeal.optionGroups ?? [];
    const comboGroups = allGroups.filter((g) => !g.bogoSide);
    const loadedBuyGroups = allGroups.filter((g) => g.bogoSide === "BUY");
    const loadedGetGroups = allGroups.filter((g) => g.bogoSide === "GET");
    if (comboGroups.length > 0) setOptionGroups(comboGroups.map(toGroupRow));
    if (loadedBuyGroups.length > 0) {
      setBuyMode("customizable");
      setBuyGroups(loadedBuyGroups.map(toGroupRow));
    }
    if (loadedGetGroups.length > 0) {
      setGetMode("customizable");
      setGetGroups(loadedGetGroups.map(toGroupRow));
    }

    setDiscountPercent(existingDeal.discountPercent ?? 10);
    setScopeItemRows(
      (existingDeal.applicableItems ?? []).map((itemId) => ({ categoryId: "", itemId }))
    );
    setApplicableCategoryIds(existingDeal.applicableCategories ?? []);
    // A deal saved since bogoItems existed carries every row there. An older one
    // has a single item per side in the flat fields — read those so editing an
    // existing deal doesn't silently drop it.
    const bogo = existingDeal.bogoItems ?? [];
    const fromRelation = (role: "BUY" | "GET"): BogoRow[] =>
      bogo
        .filter((b) => b.role === role)
        .slice()
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((b) => ({ categoryId: "", itemId: b.menuItemId, variantId: b.variantId, qty: b.qty }));

    const legacyRow = (itemId: string | null, variantId: string | null, qty: number | null): BogoRow[] =>
      itemId ? [{ categoryId: "", itemId, variantId, qty: qty ?? 1 }] : [emptyBogoRow()];

    const buyFromRelation = fromRelation("BUY");
    const getFromRelation = fromRelation("GET");
    setBuyRows(
      buyFromRelation.length > 0
        ? buyFromRelation
        : legacyRow(existingDeal.buyItemId, existingDeal.buyVariantId, existingDeal.buyQty)
    );
    setGetRows(
      getFromRelation.length > 0
        ? getFromRelation
        : legacyRow(existingDeal.getItemId, existingDeal.getVariantId, existingDeal.getQty)
    );

    setValidFrom(existingDeal.validFrom?.slice(0, 10) || todayStr);
    if (!existingDeal.validTo) {
      setAlwaysActive(true);
      setValidTo("");
    } else {
      setAlwaysActive(false);
      setValidTo(existingDeal.validTo.slice(0, 10));
    }

    if (existingDeal.startTime && existingDeal.endTime) {
      setHasTimeRestriction(true);
      setStartTime(existingDeal.startTime);
      setEndTime(existingDeal.endTime);
    }

    if (existingDeal.type === "promo_code" || existingDeal.type === "min_spend") {
      setMinSpend(existingDeal.minSpend != null ? String(existingDeal.minSpend) : "");
      if (existingDeal.flatDiscount != null) {
        setOrderDiscountValueMode("flat");
        setFlatDiscountAmount(String(existingDeal.flatDiscount));
      } else if (existingDeal.discountPercent != null) {
        setOrderDiscountValueMode("percent");
        setOrderDiscountPercent(String(existingDeal.discountPercent));
      }
    }

    setAvailableDineIn(existingDeal.availableDineIn ?? true);
    setAvailableTakeaway(existingDeal.availableTakeaway ?? true);
    setAvailableDelivery(existingDeal.availableDelivery ?? true);
    setOutletIds(existingDeal.outletIds ?? []);
    setTiers(existingDeal.tiers ?? []);
    setLimits(limitsFromDeal(existingDeal));
    setMinSpend(existingDeal.minSpend != null ? String(existingDeal.minSpend) : "");

    // Set last, in the same batch as every setter above, so the baseline below
    // is taken from a form that already holds the loaded deal.
    setFormReady(true);
  }, [isEdit, existingDeal, loadingDeal]);

  /**
   * Everything the user can change, as one string.
   *
   * Compared against the value taken when the form finished loading, so "are
   * there unsaved changes?" is one comparison rather than forty that would have
   * to be kept in step by hand every time a field is added.
   */
  const formFingerprint = useMemo(
    () =>
      JSON.stringify([
        name, code, description, imageUrl, dealType, isActive,
        dealPrice, dineInPrice, takeAwayPrice, deliveryPrice, foodpandaPrice,
        dineInPercent, takeAwayPercent, deliveryPercent, foodpandaPercent,
        discountPercent, applicableCategoryIds, scopeItemRows,
        comboRows, optionGroups,
        buyMode, getMode, buyRows, getRows, buyGroups, getGroups,
        validFrom, validTo, alwaysActive, activeDays,
        hasTimeRestriction, startTime, endTime,
        minSpend, orderDiscountValueMode, flatDiscountAmount, orderDiscountPercent,
        availableDineIn, availableTakeaway, availableDelivery, outletIds, tiers, limits,
      ]),
    [
      name, code, description, imageUrl, dealType, isActive,
      dealPrice, dineInPrice, takeAwayPrice, deliveryPrice, foodpandaPrice,
      dineInPercent, takeAwayPercent, deliveryPercent, foodpandaPercent,
      discountPercent, applicableCategoryIds, scopeItemRows,
      comboRows, optionGroups,
      buyMode, getMode, buyRows, getRows, buyGroups, getGroups,
      validFrom, validTo, alwaysActive, activeDays,
      hasTimeRestriction, startTime, endTime,
      minSpend, orderDiscountValueMode, flatDiscountAmount, orderDiscountPercent,
      availableDineIn, availableTakeaway, availableDelivery, outletIds, tiers, limits,
    ]
  );

  const savedFingerprint = useRef<string | null>(null);
  useEffect(() => {
    if (!formReady || savedFingerprint.current !== null) return;
    savedFingerprint.current = formFingerprint;
  }, [formReady, formFingerprint]);

  const isDirty = savedFingerprint.current !== null && savedFingerprint.current !== formFingerprint;

  // Covers closing the tab, reloading, and navigating to another site. The
  // browser shows its own wording here — the message is not ours to set.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // Leaving via the back arrow or Cancel: ask first if there is anything to lose.
  // pendingHref carries where the user was heading, so "Discard changes" resumes
  // that journey instead of always dumping them on the deals list.
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const leaveForm = (href = "/deals") => {
    if (isDirty) { setPendingHref(href); setConfirmLeave(true); return; }
    navigate(href);
  };

  /**
   * The sidebar, breadcrumb and header links are all react-router <Link>s, which
   * render real <a href> elements. App.tsx uses BrowserRouter rather than a data
   * router, so useBlocker does not exist here — but a capture-phase listener on
   * the document sees the click before react-router's own bubble-phase handler
   * and can stop it, which gets the same result without moving 47 routes onto
   * createBrowserRouter.
   *
   * Deliberately left alone: modified clicks and target=_blank (the user is
   * opening a second tab, not leaving this one), off-origin links and full page
   * loads (beforeunload covers those), and in-page anchors.
   */
  useEffect(() => {
    if (!isDirty) return;

    const interceptLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== "_self")) return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin) return;
      if (target.pathname === window.location.pathname) return;

      event.preventDefault();
      event.stopPropagation();
      leaveForm(target.pathname + target.search);
    };

    document.addEventListener("click", interceptLinkClick, true);
    return () => document.removeEventListener("click", interceptLinkClick, true);
    // leaveForm closes over isDirty, which is the only thing that changes here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty]);

  // Direct File Image Upload
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5MB");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("Only image files allowed (PNG, JPG, WebP)");
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const token = getAccessToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || "http://localhost:3001/api"}/upload/image`,
        {
          method: "POST",
          headers: { ...(token && { Authorization: `Bearer ${token}` }) },
          body: formData,
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setImageUrl(data.data.url);
      toast.success("Deal image uploaded successfully");
    } catch (err: any) {
      toast.error(err.message || "Image upload failed");
    } finally {
      setUploading(false);
    }
  };

  // Fixed Bundle Helpers
  const addComboRow = () => {
    const firstItem = menuItems[0];
    if (!firstItem) {
      toast.error("No food menu items found in system");
      return;
    }
    setComboRows((prev) => [
      ...prev,
      { categoryId: "", itemId: firstItem.id, variantId: null, qty: 1 },
    ]);
  };

  const removeComboRow = (idx: number) => {
    setComboRows((prev) => prev.filter((_, i) => i !== idx));
  };

  /** Appends several bundle rows at once (from the category bulk picker),
   *  skipping any item+variant pair already in the bundle. */
  const addComboRowsBulk = (picks: CategoryVariantPick[]) => {
    setComboRows((prev) => {
      const existing = new Set(prev.map((r) => `${r.itemId}:${r.variantId ?? ""}`));
      const newRows = picks
        .filter((p) => !existing.has(`${p.itemId}:${p.variantId ?? ""}`))
        .map((p) => ({ categoryId: "", itemId: p.itemId, variantId: p.variantId, qty: 1 }));
      return [...prev, ...newRows];
    });
  };

  const updateComboItem = (idx: number, itemId: string) => {
    setComboRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, itemId, variantId: null } : r))
    );
  };

  // Changing the category clears the item and size under it — the old item is no
  // longer in the narrowed dropdown, so keeping it would show a value the list
  // doesn't contain.
  const updateComboCategory = (idx: number, categoryId: string) => {
    setComboRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, categoryId, itemId: "", variantId: null } : r))
    );
  };

  const updateComboVariant = (idx: number, variantId: string | null) => {
    setComboRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, variantId } : r))
    );
  };

  const updateComboQty = (idx: number, qty: number) => {
    const validQty = Math.max(1, qty);
    setComboRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, qty: validQty } : r))
    );
  };

  // Dynamic unit conversion map from inventory API
  // Single item cost — reads the recipe-derived costPrice snapshotted when the menu item was saved
  // (same source as the Cost/Margin columns on the Food Menu list), not a live recipe recompute.
  const getItemCost = useCallback(
    (itemId: string, variantId: string | null): number => {
      const item = menuItems.find((m) => m.id === itemId);
      if (!item) return 0;
      if (variantId) {
        const v = item.variants?.find((vr) => vr.id === variantId);
        if (v) return Number(v.costPrice || 0);
      }
      return Number(item.costPrice || 0);
    },
    [menuItems]
  );

  // Total Bundle Cost (Sum of all recipe ingredient purchase costs)
  const bundleCostPrice = useMemo(() => {
    return comboRows.reduce((sum, row) => {
      const itemCost = getItemCost(row.itemId, row.variantId);
      return sum + itemCost * row.qty;
    }, 0);
  }, [comboRows, getItemCost]);

  // Total Regular Menu Selling Value (Sum of retail menu prices)
  const bundleRegularValue = useMemo(() => {
    return comboRows.reduce((sum, row) => {
      const item = menuItems.find((m) => m.id === row.itemId);
      if (!item) return sum;
      let unitPrice = Number(item.price || 0);
      if (row.variantId) {
        const v = item.variants?.find((vr) => vr.id === row.variantId);
        if (v && v.price != null) unitPrice = Number(v.price);
      }
      return sum + unitPrice * row.qty;
    }, 0);
  }, [comboRows, menuItems]);

  /**
   * A Customizable combo has no single total — the customer's picks decide it. What
   * it does have is a range: in each step, taking the N cheapest choices gives the
   * floor, the N priciest gives the ceiling. Summed across steps that yields the
   * cheapest and priciest combinations a customer can walk out with. The priciest
   * end is the one that matters for pricing: margin has to survive it.
   */
  const optionComboTotals = useMemo(() => {
    let minCost = 0;
    let maxCost = 0;
    let minSelling = 0;
    let maxSelling = 0;

    // Per step, so the card below can say which step actually varies. In practice
    // most steps are uniform ("choose any 1 pizza", every pizza Rs. 599) — the
    // range wording above only earns its place when something really does vary.
    const steps: {
      groupIndex: number;
      pick: number;
      count: number;
      minSelling: number;
      maxSelling: number;
      uniform: boolean;
    }[] = [];

    for (const [groupIndex, group] of optionGroups.entries()) {
      const priced = group.choices
        .filter((c) => c.itemId)
        .map((c) => {
          const item = menuItems.find((m) => m.id === c.itemId);
          let selling = Number(item?.price || 0);
          if (c.variantId) {
            const v = item?.variants?.find((vr) => vr.id === c.variantId);
            if (v && v.price != null) selling = Number(v.price);
          }
          return { cost: getItemCost(c.itemId, c.variantId), selling };
        });
      if (priced.length === 0) continue;

      // Can't pick more than the step actually offers.
      const pick = Math.min(group.maxSelections, priced.length);

      const byCost = [...priced].sort((a, b) => a.cost - b.cost);
      minCost += byCost.slice(0, pick).reduce((s, p) => s + p.cost, 0);
      maxCost += byCost.slice(-pick).reduce((s, p) => s + p.cost, 0);

      const bySelling = [...priced].sort((a, b) => a.selling - b.selling);
      const stepMin = bySelling.slice(0, pick).reduce((s, p) => s + p.selling, 0);
      const stepMax = bySelling.slice(-pick).reduce((s, p) => s + p.selling, 0);
      minSelling += stepMin;
      maxSelling += stepMax;

      steps.push({
        groupIndex,
        pick,
        count: priced.length,
        minSelling: stepMin,
        maxSelling: stepMax,
        uniform: Math.round(stepMin) === Math.round(stepMax),
      });
    }

    return {
      minCost, maxCost, minSelling, maxSelling, steps,
      // No spread means every combination costs the customer the same, so
      // "cheapest → priciest" and "worst case" describe a choice nobody has.
      hasSpread:
        Math.round(minSelling) !== Math.round(maxSelling) ||
        Math.round(minCost) !== Math.round(maxCost),
    };
  }, [optionGroups, menuItems, getItemCost]);

  // The figures every pricing calculation below works from. A Fixed Bundle has exact
  // totals; a Customizable combo prices against its worst case (priciest picks).
  const basisCost = dealType === "combo" ? bundleCostPrice : optionComboTotals.maxCost;
  const basisValue = dealType === "combo" ? bundleRegularValue : optionComboTotals.maxSelling;

  // Deal Profit (Deal Price - Cost Price)
  const bundleProfit = dealPrice > 0 ? dealPrice - bundleCostPrice : 0;
  const bundleProfitMargin =
    dealPrice > 0 && bundleCostPrice > 0
      ? Math.round(((dealPrice - bundleCostPrice) / dealPrice) * 100)
      : 0;

  // Customer Savings (Menu Value - Deal Price)
  const bundleSavings = bundleRegularValue > 0 && dealPrice > 0 ? bundleRegularValue - dealPrice : 0;
  const bundleSavingsPercent =
    bundleRegularValue > 0 && bundleSavings > 0
      ? Math.round((bundleSavings / bundleRegularValue) * 100)
      : 0;

  // Baseline margin if items were sold separately at full menu price (no deal applied)
  const bundleMenuMargin =
    bundleRegularValue > 0
      ? Math.round(((bundleRegularValue - bundleCostPrice) / bundleRegularValue) * 100)
      : 0;

  // Set deal price from a percentage of either the menu total (discount) or the cost (markup)
  const applyPercent = useCallback(
    (pct: number, mode: "discount" | "margin" = calcMode) => {
      const basis = mode === "discount" ? basisValue : basisCost;
      const price = basis > 0 ? Math.round(mode === "discount" ? basis * (1 - pct / 100) : basis * (1 + pct / 100)) : 0;
      setDealPrice(Math.max(0, price));
    },
    [calcMode, basisValue, basisCost]
  );

  const handlePercentInputChange = (val: string) => {
    setPercentInput(val);
    applyPercent(Math.min(100, Math.max(0, Number(val) || 0)));
  };

  const handleCalcModeChange = (mode: "discount" | "margin") => {
    setCalcMode(mode);
    if (priceMode === "percent") applyPercent(Number(percentInput) || 0, mode);
  };

  // Back-derive a display percentage from a saved Rs. amount (used when switching into percent mode)
  const pctFromPrice = useCallback(
    (price: number | null): string => {
      const basis = calcMode === "discount" ? basisValue : basisCost;
      if (!price || basis <= 0) return "";
      const pct = calcMode === "discount" ? Math.round((1 - price / basis) * 100) : Math.round((price / basis - 1) * 100);
      return pct > 0 ? String(pct) : "";
    },
    [calcMode, basisValue, basisCost]
  );

  // Percent pricing needs a computable basis. A Fixed Bundle always has one; a
  // Customizable combo has one only once its steps hold priced items, which is what
  // basisValue reflects.
  const supportsPercentPricing = basisValue > 0;
  const effectivePriceMode = supportsPercentPricing ? priceMode : "amount";

  // Rs./% is the single toggle governing both the main input and the channel override inputs below
  const handlePriceModeChange = (mode: "amount" | "percent") => {
    setPriceMode(mode);
    if (mode === "percent") {
      setPercentInput(pctFromPrice(dealPrice));
      setDineInPct(pctFromPrice(dineInPrice));
      setTakeAwayPct(pctFromPrice(takeAwayPrice));
      setDeliveryPct(pctFromPrice(deliveryPrice));
      setFoodpandaPct(pctFromPrice(foodpandaPrice));
    }
  };

  // Convert a typed channel percentage into the Rs. amount actually saved
  const applyChannelPercent = (
    pctStr: string,
    setPct: (v: string) => void,
    setPrice: (v: number | null) => void
  ) => {
    setPct(pctStr);
    if (pctStr === "") { setPrice(null); return; }
    const pct = Math.max(0, Number(pctStr) || 0);
    const basis = calcMode === "discount" ? basisValue : basisCost;
    const price = basis > 0 ? Math.round(calcMode === "discount" ? basis * (1 - pct / 100) : basis * (1 + pct / 100)) : 0;
    setPrice(Math.max(0, price));
  };

  // ── Per-channel discount-% overrides ──
  // The percentage half of the Channel Price Overrides a Fixed Bundle gets. A
  // flat-price format varies its Rs. price per channel; % Discount and Buy X Get Y
  // have no flat price to vary, so they vary their percentage instead.
  const supportsChannelPercent = dealType === "percentage" || dealType === "buy_x_get_y";

  const channelPercentRows = [
    { key: "dineIn", label: "Dine In", Icon: UtensilsCrossed, value: dineInPercent, set: setDineInPercent },
    { key: "takeAway", label: "Take Away", Icon: ShoppingBag, value: takeAwayPercent, set: setTakeAwayPercent },
    { key: "delivery", label: "Delivery", Icon: Truck, value: deliveryPercent, set: setDeliveryPercent },
    { key: "foodpanda", label: "Foodpanda", Icon: ShoppingBag, value: foodpandaPercent, set: setFoodpandaPercent },
  ];

  /** Empty stays null so the backend falls back to the base figure; 0 is a real
   *  setting ("this channel gets nothing"), so it must survive the round-trip. */
  const channelPercentValue = (raw: string): number | null =>
    raw.trim() === "" ? null : Math.min(100, Math.max(0, Number(raw) || 0));

  const renderChannelPercentOverrides = (title: string, basePercent: number, hint: string) => (
    <div className="space-y-3 pt-5 border-t border-border/60">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <p className="text-xs font-semibold text-foreground">
          {title}
        </p>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {channelPercentRows.map((ch) => (
          <div key={ch.key} className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <ch.Icon className="h-3.5 w-3.5" /> {ch.label}
            </Label>
            <div className="relative max-w-[160px]">
              <Input
                type="number"
                min={0}
                max={100}
                placeholder={`Default (${basePercent}%)`}
                value={ch.value}
                onChange={(e) =>
                  ch.set(
                    e.target.value === ""
                      ? ""
                      : String(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  )
                }
                className="h-9 text-xs font-mono pr-7"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                %
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // Option Group Helpers — shared by Choice Steps (optionGroups) and a Buy X
  // Get Y side in "Customizable" mode (buyGroups/getGroups), parameterised by
  // which setter to drive, same idiom the Bogo row helpers below already use.
  type GroupsSetter = React.Dispatch<React.SetStateAction<OptionGroupRow[]>>;

  const addOptionGroup = (setGroups: GroupsSetter = setOptionGroups) => {
    setGroups((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: "",
        choices: [],
        maxSelections: 1,
        labelEdited: false,
      },
    ]);
  };

  const removeOptionGroup = (setGroups: GroupsSetter, groupId: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
  };

  const updateGroupLabel = (setGroups: GroupsSetter, groupId: string, label: string) => {
    setGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, label, labelEdited: true } : g))
    );
  };

  const updateGroupMax = (setGroups: GroupsSetter, groupId: string, maxSelections: number) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, maxSelections: Math.max(1, maxSelections) } : g
      )
    );
  };

  /** Rewrites one choice row inside one group, leaving every other row untouched. */
  const patchChoice = (
    setGroups: GroupsSetter,
    groupId: string,
    idx: number,
    patch: Partial<OptionChoiceRow>
  ) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, choices: g.choices.map((c, i) => (i === idx ? { ...c, ...patch } : c)) }
          : g
      )
    );
  };

  const addChoiceRow = (setGroups: GroupsSetter, groupId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, choices: [...g.choices, { categoryId: "", itemId: "", variantId: null }] }
          : g
      )
    );
  };

  /** Appends several choice rows at once (from the category bulk picker),
   *  skipping any item+variant pair the group already has. */
  const addChoiceRowsBulk = (setGroups: GroupsSetter, groupId: string, picks: CategoryVariantPick[]) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const existing = new Set(g.choices.map((c) => `${c.itemId}:${c.variantId ?? ""}`));
        const newRows = picks
          .filter((p) => !existing.has(`${p.itemId}:${p.variantId ?? ""}`))
          .map((p) => ({ categoryId: "", itemId: p.itemId, variantId: p.variantId }));
        return { ...g, choices: [...g.choices, ...newRows] };
      })
    );
  };

  const removeChoiceRow = (setGroups: GroupsSetter, groupId: string, idx: number) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, choices: g.choices.filter((_, i) => i !== idx) } : g
      )
    );
  };

  // Changing the category clears the item/variant beneath it — the old item is no
  // longer in the narrowed dropdown, so keeping it would show a value the list
  // doesn't contain.
  const updateChoiceCategory = (setGroups: GroupsSetter, groupId: string, idx: number, categoryId: string) =>
    patchChoice(setGroups, groupId, idx, { categoryId, itemId: "", variantId: null });

  /** Picking an item defaults to its first variant, matching the Fixed Bundle rows. */
  const updateChoiceItem = (setGroups: GroupsSetter, groupId: string, idx: number, itemId: string) => {
    const item = menuItems.find((m) => m.id === itemId);
    patchChoice(setGroups, groupId, idx, { itemId, variantId: item?.variants?.[0]?.id ?? null });
  };

  const updateChoiceVariant = (setGroups: GroupsSetter, groupId: string, idx: number, variantId: string) =>
    patchChoice(setGroups, groupId, idx, { variantId });

  /** Both Buy X Get Y sides are edited the same way, so they share one set of
   *  helpers parameterised by which setter to drive. */
  const patchBogoRow = (
    setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>,
    idx: number,
    patch: Partial<BogoRow>
  ) => setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const addBogoRow = (setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>) =>
    setRows((prev) => [...prev, emptyBogoRow()]);

  // Deleting the last row clears it rather than leaving the side with no rows at
  // all — the table keeps its header and the button always visibly does something.
  const removeBogoRow = (setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>, idx: number) =>
    setRows((prev) => (prev.length <= 1 ? [emptyBogoRow()] : prev.filter((_, i) => i !== idx)));

  // Changing the category clears the item and size under it — the old item is no
  // longer in the narrowed dropdown.
  const updateBogoCategory = (
    setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>,
    idx: number,
    categoryId: string
  ) => patchBogoRow(setRows, idx, { categoryId, itemId: "", variantId: null });

  /** Picking an item defaults to its first size, matching the other row tables.
   *  Changing the item must clear the old size, or the deal would save a size
   *  belonging to a different dish. */
  const updateBogoQty = (
    setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>,
    idx: number,
    qty: number
  ) => patchBogoRow(setRows, idx, { qty: Math.max(1, qty) });

  const updateBogoItem = (
    setRows: React.Dispatch<React.SetStateAction<BogoRow[]>>,
    idx: number,
    itemId: string
  ) => {
    const item = menuItems.find((m) => m.id === itemId);
    patchBogoRow(setRows, idx, { itemId, variantId: item?.variants?.[0]?.id ?? null });
  };

  /**
   * How a step reads to a customer: "Choose any 2 Pizza". The noun comes from the
   * choices' shared category, not the step's label — the label is free text an
   * admin can type anything into, while the category is real data. A step mixing
   * categories has no single noun, so it falls back to a plain count.
   */
  const describeGroupPicks = (group: OptionGroupRow): string => {
    const picks = group.choices.length
      ? Math.min(group.maxSelections, group.choices.length)
      : group.maxSelections;

    const categoryIds = new Set(
      group.choices
        .filter((c) => c.itemId)
        .map((c) => menuItems.find((m) => m.id === c.itemId)?.categoryId ?? "")
    );
    const categoryName =
      categoryIds.size === 1
        ? foodCategories.find((c) => c.id === [...categoryIds][0])?.name
        : undefined;

    return categoryName
      ? `Choose any ${picks} ${categoryName}`
      : `Choose any ${picks} of ${group.choices.length}`;
  };

  /** What this step is actually called — the admin's own wording once they've
   *  typed one, otherwise the description derived from its contents. This is the
   *  single string shown in the label field, the preview, and saved to the deal. */
  const groupLabel = (group: OptionGroupRow): string =>
    group.labelEdited && group.label.trim() ? group.label : describeGroupPicks(group);

  /** Option groups → the DealOptionGroupInput[] payload shape — shared by
   *  Choice Steps and a Buy X Get Y side in "Customizable" mode. minSelections
   *  is pinned to maxSelections: every group here is "pick exactly N", the
   *  same all-required semantics a Fixed side's rows already carry. */
  const toOptionGroupInput = (groups: OptionGroupRow[]): DealOptionGroupInput[] =>
    groups.map((g, idx) => ({
      label: groupLabel(g),
      minSelections: g.maxSelections,
      maxSelections: g.maxSelections,
      displayOrder: idx,
      options: g.choices
        .filter((c) => c.itemId)
        .map((c, oIdx) => ({
          menuItemId: c.itemId,
          variantId: c.variantId,
          extraPrice: 0,
          displayOrder: oIdx,
        })),
    }));

  /** The rows that name a real item, de-duplicated — what actually gets saved. */
  const applicableItemIds = useMemo(
    () => Array.from(new Set(scopeItemRows.map((r) => r.itemId).filter(Boolean))),
    [scopeItemRows]
  );

  /**
   * What a percentage deal actually discounts, by the same rule the server
   * enforces in deal.pricing.ts's isItemEligibleForDiscount: an item qualifies by
   * being named directly, or by its category being selected. Both lists empty
   * discounts nothing (the server refuses to treat that as "everything").
   */
  const discountScopeItems = useMemo(() => {
    if (applicableItemIds.length === 0 && applicableCategoryIds.length === 0) return [];
    return menuItems.filter(
      (m) =>
        applicableItemIds.includes(m.id) ||
        (m.categoryId ? applicableCategoryIds.includes(m.categoryId) : false)
    );
  }, [menuItems, applicableItemIds, applicableCategoryIds]);

  /**
   * What this discount does to the items in scope. Priced per sellable unit —
   * a variant is what a customer actually buys, so an item with sizes is
   * measured by each size, not by its base price.
   */
  const discountImpact = useMemo(() => {
    const pct = Math.min(100, Math.max(0, discountPercent || 0));

    const units: { name: string; price: number; cost: number }[] = [];
    for (const item of discountScopeItems) {
      const variants = item.variants || [];
      if (variants.length > 0) {
        for (const v of variants) {
          units.push({
            name: `${item.name} (${v.name})`,
            price: Number(v.price ?? item.price ?? 0),
            cost: Number(v.costPrice ?? item.costPrice ?? 0),
          });
        }
      } else {
        units.push({
          name: item.name,
          price: Number(item.price || 0),
          cost: Number(item.costPrice || 0),
        });
      }
    }

    let minBefore = Infinity;
    let maxBefore = 0;
    let minAfter = Infinity;
    let maxAfter = 0;
    let minCost = Infinity;
    let maxCost = 0;
    let marginSum = 0;
    let marginCount = 0;
    // The same average taken at menu price — ROW 1's "Total Profit %", the
    // baseline ROW 2's deal margin is judged against.
    let menuMarginSum = 0;
    let menuMarginCount = 0;
    const belowCost: { name: string; after: number; cost: number; loss: number }[] = [];

    for (const unit of units) {
      if (unit.price <= 0) continue;
      const after = unit.price - itemDealDiscount({ flatDiscount: Number(limits.itemOff) > 0 ? Number(limits.itemOff) : null, maxDiscount: Number(limits.maxDiscount) || null }, unit.price, 1, pct);
      minBefore = Math.min(minBefore, unit.price);
      maxBefore = Math.max(maxBefore, unit.price);
      minAfter = Math.min(minAfter, after);
      maxAfter = Math.max(maxAfter, after);

      if (unit.cost > 0) {
        minCost = Math.min(minCost, unit.cost);
        maxCost = Math.max(maxCost, unit.cost);
        menuMarginSum += ((unit.price - unit.cost) / unit.price) * 100;
        menuMarginCount += 1;

        if (after < unit.cost) {
          belowCost.push({ name: unit.name, after, cost: unit.cost, loss: unit.cost - after });
        }
        if (after > 0) {
          marginSum += ((after - unit.cost) / after) * 100;
          marginCount += 1;
        }
      }
    }

    // Worst loss first — that's the one that decides whether the discount is viable.
    belowCost.sort((a, b) => b.loss - a.loss);

    return {
      itemCount: discountScopeItems.length,
      unitCount: units.length,
      minBefore: minBefore === Infinity ? 0 : minBefore,
      maxBefore,
      minAfter: minAfter === Infinity ? 0 : minAfter,
      maxAfter,
      minCost: minCost === Infinity ? 0 : minCost,
      maxCost,
      hasCost: maxCost > 0,
      // What the customer keeps, cheapest and priciest unit in scope.
      minSave: (minBefore === Infinity ? 0 : minBefore) * (pct / 100),
      maxSave: maxBefore * (pct / 100),
      belowCost,
      avgMargin: marginCount > 0 ? Math.round(marginSum / marginCount) : null,
      avgMenuMargin: menuMarginCount > 0 ? Math.round(menuMarginSum / menuMarginCount) : null,
      pricedUnits: marginCount,
    };
  }, [discountScopeItems, discountPercent, limits.itemOff, limits.maxDiscount]);

  /**
   * What a Buy X Get Y offer earns and gives away, across every item on both
   * sides.
   *
   * A row that pins a size is exact — the server matches that variant, so those
   * are the only prices in play. A row that has several sizes and none pinned
   * still means "any size", so it falls back to the worst case for the business:
   * bought at the cheapest, given away at the priciest. The footnote tells the
   * user which of the two they are looking at.
   */
  const bogoImpact = useMemo(() => {
    /** Prices one row: the pinned size if there is one, otherwise the size that
     *  hurts most on that side of the offer. */
    const priceRow = (row: BogoRow, worst: "cheapest" | "priciest") => {
      const item = menuItems.find((m) => m.id === row.itemId);
      if (!item) return null;

      const variants = item.variants || [];
      const units = variants.length
        ? variants.map((v) => ({
            id: v.id as string | null,
            label: v.name as string | null,
            price: Number(v.price ?? item.price ?? 0),
            cost: Number(v.costPrice ?? item.costPrice ?? 0),
          }))
        : [{ id: null, label: null, price: Number(item.price || 0), cost: Number(item.costPrice || 0) }];

      const pinned = row.variantId ? units.find((u) => u.id === row.variantId) : undefined;
      const chosen =
        pinned ??
        units.reduce((a, b) =>
          worst === "cheapest" ? (b.price < a.price ? b : a) : b.price > a.price ? b : a
        );

      const qty = Math.max(1, Number(row.qty) || 1);
      return {
        item,
        label: chosen.label,
        qty,
        price: chosen.price * qty,
        cost: chosen.cost * qty,
        // Only an unpinned row with a real choice of sizes makes this a guess.
        unpinned: units.length > 1 && !pinned,
      };
    };

    /**
     * For a "Customer Chooses" group list, compute worst-case aggregate totals
     * per group. For the buy side we use the cheapest pick per group (revenue is
     * at its lowest). For the get side we use the priciest pick per group (most
     * we could give away for free). Each group becomes one synthetic summary row.
     */
    const priceGroups = (
      groups: OptionGroupRow[],
      worst: "cheapest" | "priciest"
    ): NonNullable<ReturnType<typeof priceRow>>[] => {
      const result: NonNullable<ReturnType<typeof priceRow>>[] = [];
      for (const group of groups) {
        const priced = group.choices
          .filter((c) => c.itemId)
          .map((c) => {
            const item = menuItems.find((m) => m.id === c.itemId);
            if (!item) return null;
            const variants = item.variants || [];
            const units = variants.length
              ? variants.map((v) => ({
                  id: v.id as string | null,
                  label: v.name as string | null,
                  price: Number(v.price ?? item.price ?? 0),
                  cost: Number(v.costPrice ?? item.costPrice ?? 0),
                }))
              : [{ id: null, label: null, price: Number(item.price || 0), cost: Number(item.costPrice || 0) }];

            const pinned = c.variantId ? units.find((u) => u.id === c.variantId) : undefined;
            const chosen =
              pinned ??
              units.reduce((a, b) =>
                worst === "cheapest" ? (b.price < a.price ? b : a) : b.price > a.price ? b : a
              );
            return { item, label: chosen.label, price: chosen.price, cost: chosen.cost, unpinned: units.length > 1 && !pinned };
          })
          .filter(Boolean) as { item: (typeof menuItems)[0]; label: string | null; price: number; cost: number; unpinned: boolean }[];

        if (priced.length === 0) continue;

        const pick = Math.min(group.maxSelections, priced.length);
        const sorted = [...priced].sort((a, b) =>
          worst === "cheapest" ? a.price - b.price : b.price - a.price
        );
        const picked = sorted.slice(0, pick);

        result.push({
          item: { ...picked[0].item, name: group.label || picked.map((p) => p.item.name).join(", ") } as (typeof menuItems)[0],
          label: pick > 1 ? `${pick} picks` : picked[0].label,
          qty: 1,
          price: picked.reduce((s, p) => s + p.price, 0),
          cost: picked.reduce((s, p) => s + p.cost, 0),
          unpinned: picked.some((p) => p.unpinned),
        });
      }
      return result;
    };

    const buy =
      buyMode === "customizable"
        ? priceGroups(buyGroups, "cheapest")
        : (buyRows.map((r) => priceRow(r, "cheapest")).filter(Boolean) as NonNullable<ReturnType<typeof priceRow>>[]);

    const give =
      getMode === "customizable"
        ? priceGroups(getGroups, "priciest")
        : (getRows.map((r) => priceRow(r, "priciest")).filter(Boolean) as NonNullable<ReturnType<typeof priceRow>>[]);

    if (buy.length === 0 || give.length === 0) return null;

    const sum = (rows: typeof buy, key: "price" | "cost") =>
      rows.reduce((total, r) => total + r[key], 0);

    const revenue = sum(buy, "price");
    const giveawayValue = sum(give, "price");
    const giveawayCost = sum(give, "cost");
    const totalCost = sum(buy, "cost") + giveawayCost;
    const profit = revenue - totalCost;

    // Everything the customer carries out, at normal menu price. This is the
    // baseline the Fixed Bundle calls "Total Selling Price" — the free items are
    // part of it, because without the deal they would have been paid for.
    const regularValue = revenue + giveawayValue;

    return {
      buy,
      give,
      // ── At regular menu price ──
      regularValue,
      totalCost,
      menuMargin:
        regularValue > 0 ? Math.round(((regularValue - totalCost) / regularValue) * 100) : null,
      // ── This deal ──
      /** What the customer actually hands over: the bought items only. */
      dealPrice: revenue,
      savings: giveawayValue,
      savingsPercent: regularValue > 0 ? Math.round((giveawayValue / regularValue) * 100) : 0,
      giveawayCost,
      profit,
      margin: revenue > 0 ? Math.round((profit / revenue) * 100) : null,
      hasCost: totalCost > 0,
      variantSpread: [...buy, ...give].some((r) => r.unpinned),
    };
  }, [menuItems, buyMode, getMode, buyRows, getRows, buyGroups, getGroups]);

  // Every other deal type renders a section 4 — Pricing for the combo formats,
  // the Pricing & Cost Breakdown read-out for percentage / Buy X Get Y — so
  // validity is 5 there. Promo Code / Minimum Spend have no cost/selling
  // ladder (they aren't tied to specific items), so neither ever has a 4 —
  // its schedule card is 4, not a 5 with a gap where 4 should be.
  const validitySectionNumber = dealType === "promo_code" || dealType === "min_spend" ? 4 : 5;

  // Percentage Scope Helpers
  const addScopeItemRow = () =>
    setScopeItemRows((prev) => [...prev, { categoryId: "", itemId: "" }]);

  const removeScopeItemRow = (idx: number) =>
    setScopeItemRows((prev) => prev.filter((_, i) => i !== idx));

  // Changing the category clears the item under it — the old item is no longer in
  // the narrowed dropdown, so keeping it would display a value the list lacks.
  const updateScopeRowCategory = (idx: number, categoryId: string) =>
    setScopeItemRows((prev) =>
      prev.map((r, i) => (i === idx ? { categoryId, itemId: "" } : r))
    );

  const updateScopeRowItem = (idx: number, itemId: string) =>
    setScopeItemRows((prev) => prev.map((r, i) => (i === idx ? { ...r, itemId } : r)));

  const toggleApplicableCategory = (categoryId: string) => {
    setApplicableCategoryIds((prev) =>
      prev.includes(categoryId)
        ? prev.filter((id) => id !== categoryId)
        : [...prev, categoryId]
    );
  };

  // Save Deal
  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("Please enter a Deal Name");
      return;
    }
    if (!alwaysActive && validTo && validTo < validFrom) {
      toast.error("Valid To date cannot be before Valid From date");
      return;
    }

    if (activeDays.length === 0) {
      toast.error("Pick at least one day of the week this deal runs");
      return;
    }

    if (dealType === "combo" || dealType === "option_combo") {
      if (!dealPrice || dealPrice <= 0) {
        toast.error("Please specify a valid Deal Price");
        return;
      }
    }

    if (dealType === "combo") {
      if (comboRows.length === 0) {
        toast.error("Please add at least 1 food item to this Fixed Bundle");
        return;
      }
    } else if (dealType === "option_combo") {
      if (optionGroups.length === 0) {
        toast.error("Please add at least 1 Step / Option group for this deal");
        return;
      }
      const emptyGroup = optionGroups.find((g) => g.choices.length === 0);
      if (emptyGroup) {
        toast.error(`Please select at least 1 item for "${groupLabel(emptyGroup)}"`);
        return;
      }
      const incompleteGroup = optionGroups.find((g) => g.choices.some((c) => !c.itemId));
      if (incompleteGroup) {
        toast.error(`Pick a menu item for every choice row in "${groupLabel(incompleteGroup)}"`);
        return;
      }
      const notEnoughGroup = optionGroups.find(
        (g) => g.choices.length < g.maxSelections
      );
      if (notEnoughGroup) {
        toast.error(
          `"${groupLabel(notEnoughGroup)}" needs at least ${notEnoughGroup.maxSelections} selectable item(s)`
        );
        return;
      }
    } else if (dealType === "percentage") {
      if (!(Number(limits.itemOff) > 0) && (!discountPercent || discountPercent <= 0 || discountPercent > 100)) {
        toast.error("Please specify a discount percentage between 1 and 100");
        return;
      }
      if (applicableItemIds.length === 0 && applicableCategoryIds.length === 0) {
        toast.error("Select at least one item or category this discount applies to");
        return;
      }
    } else if (dealType === "buy_x_get_y") {
      const fixedSides = [
        { label: "buy", rows: buyRows, mode: buyMode, verb: "has to buy" },
        { label: "get", rows: getRows, mode: getMode, verb: "gets free" },
      ].filter((s) => s.mode === "fixed");
      for (const side of fixedSides) {
        const filled = side.rows.filter((r) => r.itemId);
        if (filled.length === 0) {
          toast.error(`Add at least one item the customer ${side.verb}`);
          return;
        }
        for (const row of filled) {
          const item = menuItems.find((m) => m.id === row.itemId);
          if (!item) continue;
          // A size is mandatory whenever the item has one — the server rejects
          // the save otherwise, and an unpinned row is the one that loses money.
          if ((item.variants?.length ?? 0) > 0 && !row.variantId) {
            toast.error(`Pick which size of ${item.name} the customer ${side.verb}`);
            return;
          }
          if (!row.qty || row.qty < 1) {
            toast.error(`Enter a valid quantity for ${item.name}`);
            return;
          }
        }
        const seen = new Set<string>();
        for (const row of filled) {
          const key = `${row.itemId}:${row.variantId ?? ""}`;
          if (seen.has(key)) {
            const item = menuItems.find((m) => m.id === row.itemId);
            toast.error(`${item?.name ?? "That item"} is listed twice — raise its quantity instead`);
            return;
          }
          seen.add(key);
        }
      }

      const customizableSides = [
        { label: "buy", groups: buyGroups, verb: "can buy" },
        { label: "get", groups: getGroups, verb: "can get free" },
      ].filter((s) => (s.label === "buy" ? buyMode : getMode) === "customizable");
      for (const side of customizableSides) {
        if (side.groups.length === 0) {
          toast.error(`Add at least one option group for what the customer ${side.verb}`);
          return;
        }
        const emptyGroup = side.groups.find((g) => g.choices.length === 0);
        if (emptyGroup) {
          toast.error(`Please select at least 1 item for "${groupLabel(emptyGroup)}"`);
          return;
        }
        const incompleteGroup = side.groups.find((g) => g.choices.some((c) => !c.itemId));
        if (incompleteGroup) {
          toast.error(`Pick a menu item for every choice row in "${groupLabel(incompleteGroup)}"`);
          return;
        }
        const notEnoughGroup = side.groups.find((g) => g.choices.length < g.maxSelections);
        if (notEnoughGroup) {
          toast.error(`"${groupLabel(notEnoughGroup)}" needs at least ${notEnoughGroup.maxSelections} selectable item(s)`);
          return;
        }
        for (const group of side.groups) {
          for (const choice of group.choices) {
            const item = menuItems.find((m) => m.id === choice.itemId);
            if (item && (item.variants?.length ?? 0) > 0 && !choice.variantId) {
              toast.error(`Pick which size of ${item.name} applies in "${groupLabel(group)}"`);
              return;
            }
          }
        }
      }
    } else if (dealType === "promo_code") {
      if (!code.trim()) {
        toast.error("Enter the code customers will type at checkout");
        return;
      }
      const usingPercent = orderDiscountValueMode === "percent";
      if (usingPercent) {
        if (!orderDiscountPercent || Number(orderDiscountPercent) <= 0 || Number(orderDiscountPercent) > 100) {
          toast.error("Please specify a discount percentage between 1 and 100");
          return;
        }
      } else if (!flatDiscountAmount || Number(flatDiscountAmount) <= 0) {
        toast.error("Please specify a valid discount amount");
        return;
      }
    } else if (dealType === "min_spend") {
      if (!minSpend || Number(minSpend) <= 0) {
        toast.error("Set a minimum spend for this deal to auto-apply at");
        return;
      }
      const usingPercent = orderDiscountValueMode === "percent";
      if (usingPercent) {
        if (!orderDiscountPercent || Number(orderDiscountPercent) <= 0 || Number(orderDiscountPercent) > 100) {
          toast.error("Please specify a discount percentage between 1 and 100");
          return;
        }
      } else if (!flatDiscountAmount || Number(flatDiscountAmount) <= 0) {
        toast.error("Please specify a valid discount amount");
        return;
      }
    }

    setSaving(true);
    try {
      // Every other format falls back to an auto-generated SKU when the admin
      // never touched the code field. Promo Code is the one place `code` is a
      // real, functional value — a Minimum Spend deal MUST have no code
      // (that's what makes it auto-apply), so it skips the fallback entirely.
      const finalCode =
        dealType === "promo_code"
          ? code.trim().toUpperCase() || null
          : dealType === "min_spend"
            ? null
            : code.trim() || generateCodeFromName(name) || null;
      const usingOrderDiscountPercent =
        (dealType === "promo_code" || dealType === "min_spend") && orderDiscountValueMode === "percent";
      const writableOutletIds = isSuperAdmin ? outletIds : user?.outletId ? [user.outletId] : [];
      const payload: DealInput = {
        name: name.trim(),
        code: finalCode,
        description: description.trim() || null,
        image: imageUrl || null,
        type: dealType,
        price:
          dealType === "combo" || dealType === "option_combo"
            ? Number(dealPrice)
            : null,
        dineInPrice: dineInPrice != null ? Number(dineInPrice) : null,
        takeAwayPrice: takeAwayPrice != null ? Number(takeAwayPrice) : null,
        deliveryPrice: deliveryPrice != null ? Number(deliveryPrice) : null,
        foodpandaPrice: foodpandaPrice != null ? Number(foodpandaPrice) : null,
        dineInPercent: supportsChannelPercent ? channelPercentValue(dineInPercent) : null,
        takeAwayPercent: supportsChannelPercent ? channelPercentValue(takeAwayPercent) : null,
        deliveryPercent: supportsChannelPercent ? channelPercentValue(deliveryPercent) : null,
        foodpandaPercent: supportsChannelPercent ? channelPercentValue(foodpandaPercent) : null,
        isActive,
        availableDineIn,
        availableTakeaway,
        availableDelivery,
        outletIds: writableOutletIds,
        tiers,
        validFrom,
        validTo: alwaysActive ? null : validTo || null,
        startTime: hasTimeRestriction ? startTime : null,
        endTime: hasTimeRestriction ? endTime : null,
        // All seven days is stored as "no restriction", the same thing every
        // pre-existing row already means.
        activeDays: activeDays.length === 7 ? [] : [...activeDays].sort((a, b) => a - b),
        components:
          dealType === "combo"
            ? comboRows.map((r, idx) => ({
                menuItemId: r.itemId,
                variantId: r.variantId,
                qty: r.qty,
                displayOrder: idx,
              }))
            : [],
        optionGroups: dealType === "option_combo" ? toOptionGroupInput(optionGroups) : [],
        discountPercent:
          dealType === "percentage"
            ? Number(discountPercent)
            : usingOrderDiscountPercent
              ? Number(orderDiscountPercent)
              : null,
        applicableItems: dealType === "percentage" ? applicableItemIds : [],
        applicableCategories:
          dealType === "percentage" ? applicableCategoryIds : [],
        buyMode,
        getMode,
        buyItems: dealType === "buy_x_get_y" && buyMode === "fixed" ? toBogoInput(buyRows) : [],
        getItems: dealType === "buy_x_get_y" && getMode === "fixed" ? toBogoInput(getRows) : [],
        buyGroups: dealType === "buy_x_get_y" && buyMode === "customizable" ? toOptionGroupInput(buyGroups) : [],
        getGroups: dealType === "buy_x_get_y" && getMode === "customizable" ? toOptionGroupInput(getGroups) : [],
        // A promo code may carry an optional floor too; the server already honours it.
        minSpend: Number(minSpend) > 0 ? Number(minSpend) : null,
        flatDiscount:
          (dealType === "promo_code" || dealType === "min_spend") && !usingOrderDiscountPercent
            ? Number(flatDiscountAmount)
            : null,
        ...limitsPayload(limits, dealType),
      };

      if (isEdit && id) {
        await dealService.updateDeal(id, payload);
        toast.success(`Deal "${name}" updated successfully!`);
      } else {
        await dealService.createDeal(payload);
        toast.success(`Deal "${name}" created successfully!`);
      }
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      // The form now matches what is stored, so leaving must not warn.
      savedFingerprint.current = formFingerprint;
      navigate("/deals");
    } catch (err: any) {
      toast.error(err.message || "Failed to save deal");
    } finally {
      setSaving(false);
    }
  };

  if (isEdit && loadingDeal) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* TOP PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/80 pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => leaveForm()}
            className="rounded-xl hover:bg-muted/80"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          {/* The Active/Draft state lives on the labelled toggle in section 1, and
              the breadcrumb above already says Add New / Edit — neither is
              repeated here. */}
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
            {isEdit ? "Edit Deal & Combo" : "Create New Deal & Combo"}
          </h1>
        </div>

        {/* Action Buttons — the only place the form is saved from */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          {isDirty && (
            <span className="text-[11px] text-muted-foreground mr-1">Unsaved changes</span>
          )}
          <Button variant="outline" size="sm" onClick={() => leaveForm()}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="bg-primary text-primary-foreground hover:bg-primary/90 font-semibold px-5"
            onClick={handleSave}
            disabled={saving}
          >
            {saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
            {isEdit ? "Update Deal" : "Publish Deal"}
          </Button>
        </div>
      </div>

      {/* SECTION 1: General Information */}
      <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-foreground">
                    1. General Information
                  </CardTitle>
                </div>
                <div className="flex items-center gap-2 bg-background px-2.5 py-1 rounded-lg border">
                  <span className="text-xs font-semibold text-muted-foreground">Active:</span>
                  <Switch checked={isActive} onCheckedChange={setIsActive} />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">

                {/* Left: Title + Description — fills remaining space */}
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-foreground/80">
                      Deal Title <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      placeholder="e.g. Mega Crunch Duo Combo, Family Feast Pizza Pack"
                      value={name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      className="h-11 text-sm font-semibold placeholder:font-normal"
                    />
                  </div>

                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                    <Label className="text-xs font-semibold text-foreground/80">
                      Description
                    </Label>
                    <Textarea
                      placeholder="e.g. 1 Large Chicken Fajita Pizza + 1 Loaded Fries + 1.5L Cold Drink. Served hot and fresh!"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="text-xs resize-none flex-1"
                      style={{ flex: 1, minHeight: "90px" }}
                    />
                  </div>
                </div>

                {/* Right: Promotional Image — fixed 200px wide square box */}
                <div className="flex w-full shrink-0 flex-col gap-1.5 sm:w-[200px]">
                  <Label className="text-xs font-semibold text-foreground/80">
                    Cover Image
                  </Label>

                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                    accept="image/*"
                    className="hidden"
                  />

                  {!imageUrl ? (
                    <div
                      onClick={() => !uploading && fileInputRef.current?.click()}
                      style={{
                        flex: 1,
                        minHeight: "165px",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "10px",
                        border: "2px dashed hsl(var(--border))",
                        borderRadius: "12px",
                        cursor: uploading ? "wait" : "pointer",
                        backgroundColor: "transparent",
                        transition: "all 0.15s ease",
                        userSelect: "none",
                      }}
                      className="group hover:bg-muted/30"
                      onMouseEnter={e => (e.currentTarget.style.borderColor = "hsl(var(--primary) / 0.5)")}
                      onMouseLeave={e => (e.currentTarget.style.borderColor = "hsl(var(--border))")}
                    >
                      <div className="w-11 h-11 rounded-full bg-muted flex items-center justify-center text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
                        {uploading ? (
                          <Loader2 className="w-5 h-5 animate-spin text-primary" />
                        ) : (
                          <Upload className="w-5 h-5" />
                        )}
                      </div>
                      <div className="text-center px-2">
                        <p className="text-xs font-bold text-foreground leading-tight">
                          {uploading ? "Uploading…" : "Click to Upload"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1 leading-normal">
                          PNG, JPG, WebP<br />Max 5 MB
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        flex: 1,
                        minHeight: "165px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        padding: "8px",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "12px",
                      }}
                      className="bg-muted/20"
                    >
                      {/* Image Preview */}
                      <div style={{ flex: 1, borderRadius: "8px", overflow: "hidden", border: "1px solid hsl(var(--border))" }}>
                        <img
                          src={imageUrl}
                          alt="Deal cover"
                          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                        />
                      </div>
                      {/* Actions */}
                      <div style={{ display: "flex", gap: "6px" }}>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploading}
                          className="h-8 text-xs font-semibold gap-1.5 flex-1"
                        >
                          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          Replace
                        </Button>
                        <Button aria-label="Delete"
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setImageUrl("")}
                          disabled={uploading}
                          className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

              </div>
            </CardContent>
          </Card>

          {/* SECTION 2: Choose Deal Format */}
          <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-sm font-semibold text-foreground">
                2. Choose Deal Format
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                {(
                  [
                    {
                      type: "combo" as const,
                      icon: Package,
                      title: "Fixed Bundle",
                    },
                    {
                      type: "option_combo" as const,
                      icon: Layers,
                      title: "Customizable",
                    },
                    {
                      type: "percentage" as const,
                      icon: Percent,
                      title: "% Discount",
                    },
                    {
                      type: "buy_x_get_y" as const,
                      icon: Gift,
                      title: "Buy X Get Y",
                    },
                    {
                      type: "promo_code" as const,
                      icon: Ticket,
                      title: "Promo Code",
                    },
                    {
                      type: "min_spend" as const,
                      icon: PiggyBank,
                      title: "Minimum Spend",
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const selected = dealType === opt.type;
                  return (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => setDealType(opt.type)}
                      className={cn(
                        "relative p-2.5 sm:p-3.5 rounded-xl border text-left transition-colors flex items-center gap-2 sm:gap-3 select-none cursor-pointer",
                        selected
                          ? "border-primary bg-primary/[0.06]"
                          : "border-border bg-transparent hover:border-primary/40 hover:bg-muted/30"
                      )}
                    >
                      {/* Selected checkmark */}
                      {selected && (
                        <span className="absolute top-2.5 right-2.5 h-4 w-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}

                      {/* Icon */}
                      <div
                        className={cn(
                          "hidden w-9 h-9 rounded-lg items-center justify-center shrink-0 transition-colors min-[400px]:flex",
                          selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </div>

                      {/* Title */}
                      <p className="font-semibold text-sm leading-tight text-foreground">
                        {opt.title}
                      </p>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* SECTION 3: Included Bundle Items (Fixed Bundle only) — shown BEFORE pricing */}
          {dealType === "combo" && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <span>3. Included Bundle Items</span>
                      {comboRows.length > 0 && (
                        <span className="ml-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                          {comboRows.length}
                        </span>
                      )}
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setCategoryPickerTarget(categoryPickerTarget === "combo" ? null : "combo")}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      <ListPlus className="h-3.5 w-3.5" /> Bulk Add
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={addComboRow}
                      className="gap-1.5 text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Item
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-4 space-y-3">
                {categoryPickerTarget === "combo" && (
                  <CategoryVariantPicker
                    categories={foodCategories}
                    menuItems={menuItems}
                    existingKeys={new Set(comboRows.map((r) => `${r.itemId}:${r.variantId ?? ""}`))}
                    onAdd={(picks) => {
                      addComboRowsBulk(picks);
                      setCategoryPickerTarget(null);
                    }}
                    onClose={() => setCategoryPickerTarget(null)}
                  />
                )}
                {comboRows.length === 0 ? (
                  <div className="text-center py-12 space-y-3 border-2 border-dashed border-border/60 rounded-xl bg-muted/10">
                    <div className="w-12 h-12 rounded-full bg-muted/60 flex items-center justify-center mx-auto">
                      <Package className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">No items added yet</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Add the food items that come bundled in this deal</p>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={addComboRow} className="text-xs gap-1.5">
                      <Plus className="h-3.5 w-3.5" /> Add First Item
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Header row */}
                    <div className="hidden gap-2 px-3 pb-1 text-xs font-medium text-muted-foreground sm:grid" style={{ gridTemplateColumns: ITEM_ROW_GRID }}>
                      <span>Category</span>
                      <span>Menu Item</span>
                      <span>Size / Variant</span>
                      <span className="text-right">Cost</span>
                      <span className="text-right">Selling</span>
                      <span className="text-center">Qty</span>
                      <span />
                    </div>

                    {/* Item rows */}
                    <div className="space-y-1.5">
                      {comboRows.map((row, idx) => {
                        const selectedItem = menuItems.find((m) => m.id === row.itemId);
                        const activeCategoryId = selectedItem?.categoryId ?? row.categoryId;
                        const itemChoices = activeCategoryId
                          ? menuItems.filter((m) => m.categoryId === activeCategoryId)
                          : menuItems;
                        const variants = selectedItem?.variants || [];
                        let unitPrice = Number(selectedItem?.price || 0);
                        if (row.variantId) {
                          const v = variants.find((vr) => vr.id === row.variantId);
                          if (v && v.price != null) unitPrice = Number(v.price);
                        }
                        const unitCost = row.itemId ? getItemCost(row.itemId, row.variantId) : 0;

                        return (
                          <div
                            key={idx}
                            className="item-row grid gap-2 items-center px-3 py-2.5 rounded-lg border border-border/60 bg-background hover:bg-muted/20 transition-colors"
                            style={{ "--cols": ITEM_ROW_GRID } as React.CSSProperties}
                          >
                            <Select
                              value={activeCategoryId || "all"}
                              onValueChange={(val) => updateComboCategory(idx, val === "all" ? "" : val)}
                            >
                              <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                <SelectValue placeholder="All categories" />
                              </SelectTrigger>
                              <SelectContent className="max-h-60">
                                <SelectItem value="all" className="text-xs">All Categories</SelectItem>
                                {foodCategories.map((c) => (
                                  <SelectItem key={c.id} value={c.id} className="text-xs">
                                    {c.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[10px] font-mono text-muted-foreground shrink-0 w-4 text-right">{idx + 1}.</span>
                              <Select
                                value={row.itemId}
                                onValueChange={(val) => updateComboItem(idx, val)}
                              >
                                <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                  <SelectValue placeholder="Select item…" />
                                </SelectTrigger>
                                <SelectContent className="max-h-60">
                                  {itemChoices.length === 0 ? (
                                    <div className="px-2 py-3 text-xs text-muted-foreground text-center">
                                      No items in this category
                                    </div>
                                  ) : (
                                    itemChoices.map((item) => (
                                      <SelectItem key={item.id} value={item.id} className="text-xs">
                                        {item.name}
                                      </SelectItem>
                                    ))
                                  )}
                                </SelectContent>
                              </Select>
                            </div>

                            <div>
                              {variants.length > 0 ? (
                                <Select
                                  value={row.variantId || variants[0]?.id || ""}
                                  onValueChange={(val) => updateComboVariant(idx, val)}
                                >
                                  <SelectTrigger
                                    className={cn(
                                      "h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1",
                                      !row.variantId && "ring-1 ring-destructive/50"
                                    )}
                                  >
                                    <SelectValue placeholder="Select size…" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {variants.map((v) => (
                                      <SelectItem key={v.id} value={v.id} className="text-xs">
                                        {v.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              ) : (
                                <span className="text-xs text-muted-foreground px-1">—</span>
                              )}
                            </div>

                            <span className="text-xs font-mono text-muted-foreground text-right">
                              {unitCost > 0 ? `Rs. ${(unitCost * row.qty).toLocaleString()}` : "—"}
                            </span>

                            <span className="text-xs font-mono font-semibold text-right text-foreground">
                              {row.itemId ? `Rs. ${(unitPrice * row.qty).toLocaleString()}` : "—"}
                            </span>

                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => updateComboQty(idx, row.qty - 1)}
                                className="w-6 h-6 rounded-md bg-muted hover:bg-primary/10 hover:text-primary text-foreground flex items-center justify-center font-semibold text-sm leading-none transition-colors"
                              >
                                −
                              </button>
                              <span className="w-6 text-center text-xs font-mono font-bold">{row.qty}</span>
                              <button
                                type="button"
                                onClick={() => updateComboQty(idx, row.qty + 1)}
                                className="w-6 h-6 rounded-md bg-muted hover:bg-primary/10 hover:text-primary text-foreground flex items-center justify-center font-semibold text-sm leading-none transition-colors"
                              >
                                +
                              </button>
                            </div>

                            <Button aria-label="Delete"
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeComboRow(idx)}
                              className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* SECTION 3: Choice Steps & Groups (Customizable option_combo only) */}
          {dealType === "option_combo" && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <span>3. Choice Steps & Groups</span>
                      {optionGroups.length > 0 && (
                        <span className="ml-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                          {optionGroups.length}
                        </span>
                      )}
                    </CardTitle>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => addOptionGroup(setOptionGroups)}
                    className="gap-1.5 text-xs font-semibold shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Step Group
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-4">
                {optionGroups.length === 0 ? (
                  <div className="text-center py-12 space-y-3 border-2 border-dashed border-border/60 rounded-xl bg-muted/10">
                    <div className="w-12 h-12 rounded-full bg-muted/60 flex items-center justify-center mx-auto">
                      <Layers className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">No selection steps created yet</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Create choice groups so customers can pick their own items</p>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => addOptionGroup(setOptionGroups)} className="text-xs gap-1.5">
                      <Plus className="h-3.5 w-3.5" /> Add First Step Group
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {optionGroups.map((group, gIdx) => (
                      <div key={group.id} className="rounded-xl border border-border/60 bg-muted/10 overflow-hidden">

                        {/* Group header — label, how many the customer picks, remove */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 bg-muted/20">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="h-6 w-6 rounded-lg bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center shrink-0">
                              #{gIdx + 1}
                            </span>
                            <Input
                              value={groupLabel(group)}
                              onChange={(e) => updateGroupLabel(setOptionGroups, group.id, e.target.value)}
                              placeholder="e.g. Choose 1st Pizza Flavor"
                              className="h-8 text-xs font-semibold max-w-sm"
                            />
                          </div>

                          <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                            <div className="flex items-center gap-1.5">
                              <Label className="text-xs text-muted-foreground font-medium whitespace-nowrap">
                                Customer Picks:
                              </Label>
                              <Input
                                type="number"
                                min={1}
                                value={group.maxSelections}
                                onChange={(e) => updateGroupMax(setOptionGroups, group.id, Number(e.target.value))}
                                className="h-8 w-16 text-xs text-center font-bold"
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => removeOptionGroup(setOptionGroups, group.id)}
                              className="h-8 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove
                            </Button>
                          </div>
                        </div>

                        {/* Bulk-add trigger + inline picker */}
                        <div className="px-3 pt-3">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setCategoryPickerTarget(
                                categoryPickerTarget && typeof categoryPickerTarget === "object" && categoryPickerTarget.kind === "optionGroup" && categoryPickerTarget.groupId === group.id
                                  ? null
                                  : { kind: "optionGroup", groupId: group.id }
                              )
                            }
                            className="h-7 text-xs gap-1.5 font-semibold"
                          >
                            <ListPlus className="h-3.5 w-3.5" /> Bulk Add From Category
                          </Button>
                        </div>
                        {typeof categoryPickerTarget === "object" && categoryPickerTarget?.kind === "optionGroup" && categoryPickerTarget.groupId === group.id && (
                          <div className="px-3 pt-3">
                            <CategoryVariantPicker
                              categories={foodCategories}
                              menuItems={menuItems}
                              existingKeys={new Set(group.choices.map((c) => `${c.itemId}:${c.variantId ?? ""}`))}
                              onAdd={(picks) => {
                                addChoiceRowsBulk(setOptionGroups, group.id, picks);
                                setCategoryPickerTarget(null);
                              }}
                              onClose={() => setCategoryPickerTarget(null)}
                            />
                          </div>
                        )}

                        {/* Choices list */}
                        <div className="p-3">
                          {group.choices.length === 0 ? (
                            <div className="text-center py-6 border border-dashed rounded-lg bg-background/50 space-y-2">
                              <p className="text-xs text-muted-foreground">No choices added to this step yet</p>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => addChoiceRow(setOptionGroups, group.id)}
                                className="text-xs gap-1.5"
                              >
                                <Plus className="h-3.5 w-3.5" /> Add Choice
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {/* Header row */}
                              <div className="hidden gap-2 px-3 pb-1 text-xs font-medium text-muted-foreground sm:grid" style={{ gridTemplateColumns: ITEM_ROW_GRID_NO_QTY }}>
                                <span>Category</span>
                                <span>Menu Item</span>
                                <span>Size / Variant</span>
                                <span className="text-right">Cost</span>
                                <span className="text-right">Selling</span>
                                <span />
                              </div>

                              <div className="space-y-1.5">
                                {group.choices.map((choice, cIdx) => {
                                  const selectedItem = menuItems.find((m) => m.id === choice.itemId);
                                  const activeCategoryId = selectedItem?.categoryId ?? choice.categoryId;
                                  const itemChoices = activeCategoryId
                                    ? menuItems.filter((m) => m.categoryId === activeCategoryId)
                                    : menuItems;
                                  const variants = selectedItem?.variants || [];
                                  let unitPrice = Number(selectedItem?.price || 0);
                                  if (choice.variantId) {
                                    const v = variants.find((vr) => vr.id === choice.variantId);
                                    if (v && v.price != null) unitPrice = Number(v.price);
                                  }
                                  const unitCost = choice.itemId ? getItemCost(choice.itemId, choice.variantId) : 0;

                                  return (
                                    <div
                                      key={cIdx}
                                      className="item-row grid gap-2 items-center px-3 py-2.5 rounded-lg border border-border/60 bg-background hover:bg-muted/20 transition-colors"
                                      style={{ "--cols": ITEM_ROW_GRID_NO_QTY } as React.CSSProperties}
                                    >
                                      <Select
                                        value={activeCategoryId || "all"}
                                        onValueChange={(val) =>
                                          updateChoiceCategory(setOptionGroups, group.id, cIdx, val === "all" ? "" : val)
                                        }
                                      >
                                        <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                          <SelectValue placeholder="All categories" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-60">
                                          <SelectItem value="all" className="text-xs">All Categories</SelectItem>
                                          {foodCategories.map((c) => (
                                            <SelectItem key={c.id} value={c.id} className="text-xs">
                                              {c.name}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>

                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-[10px] font-mono text-muted-foreground shrink-0 w-4 text-right">{cIdx + 1}.</span>
                                        <Select
                                          value={choice.itemId}
                                          onValueChange={(val) => updateChoiceItem(setOptionGroups, group.id, cIdx, val)}
                                        >
                                          <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                            <SelectValue placeholder="Select item…" />
                                          </SelectTrigger>
                                          <SelectContent className="max-h-60">
                                            {itemChoices.length === 0 ? (
                                              <div className="px-2 py-3 text-xs text-muted-foreground text-center">
                                                No items in this category
                                              </div>
                                            ) : (
                                              itemChoices.map((item) => (
                                                <SelectItem key={item.id} value={item.id} className="text-xs">
                                                  {item.name}
                                                </SelectItem>
                                              ))
                                            )}
                                          </SelectContent>
                                        </Select>
                                      </div>

                                      <div>
                                        {variants.length > 0 ? (
                                          <Select
                                            value={choice.variantId || variants[0]?.id || ""}
                                            onValueChange={(val) => updateChoiceVariant(setOptionGroups, group.id, cIdx, val)}
                                          >
                                            <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                              <SelectValue placeholder="Select size…" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {variants.map((v) => (
                                                <SelectItem key={v.id} value={v.id} className="text-xs">
                                                  {v.name}
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <span className="text-xs text-muted-foreground px-1">—</span>
                                        )}
                                      </div>

                                      {/* Line cost */}
                                      <span className="text-xs font-mono text-muted-foreground text-right">
                                        {unitCost > 0 ? `Rs. ${unitCost.toLocaleString()}` : "—"}
                                      </span>

                                      {/* Line selling price */}
                                      <span className="text-xs font-mono font-semibold text-right text-foreground">
                                        {choice.itemId ? `Rs. ${unitPrice.toLocaleString()}` : "—"}
                                      </span>

                                      {/* Delete */}
                                      <Button aria-label="Delete"
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => removeChoiceRow(setOptionGroups, group.id, cIdx)}
                                        className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Add Choice button */}
                          <div className="pt-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => addChoiceRow(setOptionGroups, group.id)}
                              className="h-7 text-xs gap-1.5 font-semibold"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add Choice
                            </Button>
                          </div>
                        </div>

                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* SECTION 4: Pricing & Channels (combo / option_combo) */}
          {(dealType === "combo" || dealType === "option_combo") && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <CardTitle className="text-sm font-semibold text-foreground">
                      4. Pricing & Cost Breakdown
                    </CardTitle>
                  </div>
                  {dealType === "combo" && comboRows.length > 0 && (
                    <Badge variant="outline" className="text-xs font-mono self-start sm:self-auto gap-1">
                      <Calculator className="h-3.5 w-3.5 text-muted-foreground" />
                      Cost-to-Price Calculator Active
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-6">

                {/* ── ROW 1 · AT MENU PRICE (baseline, informational) ── */}
                {dealType === "combo" && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">At Regular Menu Price</p>
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                      {/* Total Cost */}
                      <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted-foreground">
                            Total Cost
                          </span>
                          {bundleCostPrice > 0 ? (
                            <Badge variant="secondary" className="text-[11px] px-1.5 py-0">
                              Recipe Cost
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[11px] text-muted-foreground px-1.5 py-0">
                              No Recipe
                            </Badge>
                          )}
                        </div>
                        <div>
                          <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                            Rs.&nbsp;{bundleCostPrice.toLocaleString()}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                            {bundleCostPrice > 0
                              ? "Raw ingredients & recipe cost"
                              : "Set recipes in Menu Items for live cost"}
                          </p>
                        </div>
                      </div>

                      {/* Total Selling Price */}
                      <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Total Selling Price
                        </span>
                        <div>
                          <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                            Rs.&nbsp;{bundleRegularValue.toLocaleString()}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                            Standalone menu retail value
                          </p>
                        </div>
                      </div>

                      {/* Total Profit % at menu price */}
                      <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Total Profit %
                        </span>
                        <div>
                          <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                            {bundleRegularValue > 0 ? `${bundleMenuMargin}%` : "—"}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                            Margin before any deal discount
                          </p>
                        </div>
                      </div>

                    </div>
                  </div>
                )}

                {/* ── ROW 2 · THIS DEAL (the decision, updates live) ── */}
                {dealType === "combo" && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-primary">This Deal</p>
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                      {/* Deal Price */}
                      <div className="sm:col-span-3 rounded-xl border border-primary bg-primary/[0.06] p-4 flex flex-col justify-between gap-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-primary">
                            Deal Price
                          </span>
                          {bundleSavingsPercent > 0 && (
                            <span className="text-xs font-bold text-primary px-2 py-0.5 rounded bg-primary/10">
                              {bundleSavingsPercent}% OFF
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-xl font-semibold font-mono text-primary tracking-tight">
                            Rs.&nbsp;{(dealPrice || 0).toLocaleString()}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                            {bundleSavings > 0
                              ? `Customer saves Rs. ${bundleSavings.toLocaleString()}`
                              : "Customer pays at POS & Web"}
                          </p>
                        </div>
                      </div>

                      {/* Deal Profit % */}
                      <div className={cn(
                        "sm:col-span-3 rounded-xl border p-4 flex flex-col justify-between gap-2 transition-all",
                        dealPrice > 0 && bundleProfit > 0
                          ? "border-border/70 bg-muted/25"
                          : "border-border/70 bg-muted/25"
                      )}>
                        <span className={cn(
                          "text-xs font-semibold flex items-center gap-1.5",
                          bundleProfit > 0 ? "text-foreground" : "text-muted-foreground"
                        )}>
                          Deal Profit %
                        </span>
                        <div>
                          {dealPrice > 0 && bundleCostPrice > 0 ? (
                            <>
                              <div className="flex items-baseline gap-1.5">
                                <p className={cn(
                                  "text-xl font-semibold font-mono tracking-tight",
                                  bundleProfit > 0 ? "text-foreground" : "text-destructive"
                                )}>
                                  {bundleProfitMargin}%
                                </p>
                                <span className="text-xs font-mono font-bold text-muted-foreground">
                                  (Rs.&nbsp;{bundleProfit.toLocaleString()})
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                                Profit over ingredient cost
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="text-xl font-semibold font-mono text-muted-foreground/75">—</p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {dealPrice > 0 ? "Add recipes for profit %" : "Enter deal price below"}
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                    </div>
                  </div>
                )}
                {dealType === "option_combo" && optionComboTotals.maxSelling > 0 && (
                  <>
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground">At Regular Menu Price</p>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                        {/* Total Cost range */}
                        <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                              Total Cost
                            </span>
                            {optionComboTotals.maxCost > 0 ? (
                              <Badge variant="secondary" className="text-[11px] px-1.5 py-0">Recipe Cost</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[11px] text-muted-foreground px-1.5 py-0">No Recipe</Badge>
                            )}
                          </div>
                          <div>
                            <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                              {optionComboTotals.maxCost > 0
                                ? moneyRange(optionComboTotals.minCost, optionComboTotals.maxCost)
                                : "—"}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                              {optionComboTotals.maxCost === 0
                                ? "Set recipes in Menu Items for live cost"
                                : optionComboTotals.hasSpread
                                ? "Cheapest → priciest picks"
                                : "Same whichever options are picked"}
                            </p>
                          </div>
                        </div>

                        {/* Total Selling range */}
                        <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            Total Selling Price
                          </span>
                          <div>
                            <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                              {moneyRange(optionComboTotals.minSelling, optionComboTotals.maxSelling)}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                              {optionComboTotals.hasSpread
                                ? "Standalone menu retail value, cheapest → priciest"
                                : "Standalone menu retail value"}
                            </p>
                          </div>
                        </div>

                        {/* Worst-case menu margin */}
                        <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            Total Profit %
                          </span>
                          <div>
                            <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                              {optionComboTotals.maxCost > 0
                                ? `${Math.round(((optionComboTotals.maxSelling - optionComboTotals.maxCost) / optionComboTotals.maxSelling) * 100)}%`
                                : "—"}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                              {optionComboTotals.hasSpread
                                ? "Margin at the priciest combination"
                                : "Margin before any deal discount"}
                            </p>
                          </div>
                        </div>

                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-primary">This Deal</p>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                        {/* Deal Price + biggest discount the customer can extract */}
                        <div className="sm:col-span-3 rounded-xl border border-primary bg-primary/[0.06] p-4 flex flex-col justify-between gap-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-primary">
                              Deal Price
                            </span>
                            {dealPrice > 0 && optionComboTotals.maxSelling > dealPrice && (
                              <span className="text-xs font-bold text-primary px-2 py-0.5 rounded bg-primary/10">
                                up to {Math.round(((optionComboTotals.maxSelling - dealPrice) / optionComboTotals.maxSelling) * 100)}% OFF
                              </span>
                            )}
                          </div>
                          <div>
                            <p className="text-xl font-semibold font-mono text-primary tracking-tight">
                              Rs.&nbsp;{(dealPrice || 0).toLocaleString()}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                              {dealPrice > 0 && optionComboTotals.maxSelling > dealPrice
                                ? `Customer saves up to Rs. ${Math.round(optionComboTotals.maxSelling - dealPrice).toLocaleString()}`
                                : "Customer pays at POS & Web"}
                            </p>
                          </div>
                        </div>

                        {/* Worst-case profit — the number that must stay positive */}
                        <div className={cn(
                          "sm:col-span-3 rounded-xl border p-4 flex flex-col justify-between gap-2 transition-all",
                          dealPrice > 0 && optionComboTotals.maxCost > 0 && dealPrice > optionComboTotals.maxCost
                            ? "border-border/70 bg-muted/25"
                            : dealPrice > 0 && optionComboTotals.maxCost > 0
                            ? "border-destructive/40 bg-destructive/[0.04]"
                            : "border-border/70 bg-muted/25"
                        )}>
                          <span className={cn(
                            "text-xs font-semibold flex items-center gap-1.5",
                            dealPrice > optionComboTotals.maxCost && optionComboTotals.maxCost > 0
                              ? "text-foreground"
                              : "text-muted-foreground"
                          )}>
                            {optionComboTotals.hasSpread ? "Worst-Case Profit %" : "Deal Profit %"}
                          </span>
                          <div>
                            {dealPrice > 0 && optionComboTotals.maxCost > 0 ? (
                              <>
                                <div className="flex items-baseline gap-1.5">
                                  <p className={cn(
                                    "text-xl font-semibold font-mono tracking-tight",
                                    dealPrice > optionComboTotals.maxCost
                                      ? "text-foreground"
                                      : "text-destructive"
                                  )}>
                                    {Math.round(((dealPrice - optionComboTotals.maxCost) / dealPrice) * 100)}%
                                  </p>
                                  <span className="text-xs font-mono font-bold text-muted-foreground">
                                    (Rs.&nbsp;{Math.round(dealPrice - optionComboTotals.maxCost).toLocaleString()})
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                                  {optionComboTotals.hasSpread
                                    ? "If the customer picks the priciest options"
                                    : "Profit over ingredient cost"}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-xl font-semibold font-mono text-muted-foreground/75">—</p>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {dealPrice > 0 ? "Add recipes for profit %" : "Enter deal price below"}
                                </p>
                              </>
                            )}
                          </div>
                        </div>

                      </div>
                    </div>
                  </>
                )}

                {/* Which step is responsible for any spread */}
                {dealType === "option_combo" && optionComboTotals.steps.length > 0 && (
                  <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Price Per Step
                      </p>
                      <span className="text-xs text-muted-foreground">
                        {optionComboTotals.hasSpread
                          ? "One step or more varies, so the totals above are a range"
                          : "Every step is one fixed price, so the totals above are exact"}
                      </span>
                    </div>

                    {optionComboTotals.steps.map((step) => {
                      const group = optionGroups[step.groupIndex];
                      return (
                        <div
                          key={step.groupIndex}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs"
                        >
                          <span className="text-foreground/90 truncate">
                            <span className="font-mono text-muted-foreground mr-1.5">
                              #{step.groupIndex + 1}
                            </span>
                            {group ? groupLabel(group) : `Step ${step.groupIndex + 1}`}
                            <span className="text-muted-foreground">
                              {" "}· {step.count} option{step.count !== 1 ? "s" : ""}, picks {step.pick}
                            </span>
                          </span>
                          <span className="font-mono shrink-0">
                            <span className="text-foreground">
                              {moneyRange(step.minSelling, step.maxSelling)}
                            </span>
                            {!step.uniform && (
                              <span className="text-muted-foreground"> · varies by option</span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* ── ROW 3 · SET DEAL PRICE — one Rs./% toggle drives the input and the presets ── */}
                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Label className="text-xs font-bold text-foreground uppercase tracking-wide">
                      Set Deal Price <span className="text-destructive">*</span>
                    </Label>
                    {supportsPercentPricing && (
                      <div className="inline-flex items-center rounded-lg border border-border/70 bg-muted/30 p-0.5">
                        <button
                          type="button"
                          onClick={() => handlePriceModeChange("amount")}
                          className={cn(
                            "text-xs font-bold px-3 py-1.5 rounded-md transition-all",
                            priceMode === "amount"
                              ? "bg-primary text-primary-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          Rs. Amount
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePriceModeChange("percent")}
                          className={cn(
                            "text-xs font-bold px-3 py-1.5 rounded-md transition-all",
                            priceMode === "percent"
                              ? "bg-primary text-primary-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          % Percent
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4">
                    {/* Main input — shape follows the toggle above */}
                    <div className="space-y-1 w-full sm:w-56 shrink-0">
                      {effectivePriceMode === "amount" ? (
                        <div className="relative">
                          <Input
                            type="number"
                            min={0}
                            placeholder="e.g. 1999"
                            value={dealPrice || ""}
                            onChange={(e) => setDealPrice(Math.max(0, Number(e.target.value)))}
                            className="h-11 text-base font-semibold font-mono border-primary/50 bg-primary/[0.02] pl-10"
                          />
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono">
                            Rs.
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="relative">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              placeholder="e.g. 20"
                              value={percentInput}
                              onChange={(e) => handlePercentInputChange(e.target.value)}
                              className="h-11 text-base font-semibold font-mono border-primary/50 bg-primary/[0.02] pr-9"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono">
                              %
                            </span>
                          </div>
                          <p className="text-[10px] font-mono text-muted-foreground pl-0.5">
                            = Rs. {(dealPrice || 0).toLocaleString()}
                          </p>
                        </>
                      )}
                    </div>

                    {/* Percent basis — only meaningful once % mode is selected (Fixed Bundle only) */}
                    {effectivePriceMode === "percent" && (
                      <div className="space-y-1">
                        <span className="text-[10px] text-muted-foreground block">Percent of</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCalcModeChange("discount")}
                            className={cn(
                              "text-[11px] font-bold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1",
                              calcMode === "discount"
                                ? "bg-muted text-foreground shadow-xs"
                                : "text-muted-foreground/70 hover:text-muted-foreground"
                            )}
                          >
                            {dealType === "combo" ? "Off Menu Price" : "Off Priciest Menu Value"}
                          </button>
                          {basisCost > 0 && (
                            <button
                              type="button"
                              onClick={() => handleCalcModeChange("margin")}
                              className={cn(
                                "text-[11px] font-bold px-2.5 py-1.5 rounded-md transition-all flex items-center gap-1",
                                calcMode === "margin"
                                  ? "bg-muted text-foreground shadow-xs"
                                  : "text-muted-foreground/70 hover:text-muted-foreground"
                              )}
                            >
                              {dealType === "combo" ? "Markup on Cost" : "Markup on Priciest Cost"}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                </div>

                {/* ── CHANNEL OVERRIDES — same Rs./% toggle as the main price above ── */}
                <div className="space-y-2.5 pt-2 border-t border-border/50">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-foreground">
                      Channel Price Overrides
                    </p>
                    <span className="text-[10px] text-muted-foreground">
                      {effectivePriceMode === "amount"
                        ? `Leave empty to use base deal price (Rs. ${(dealPrice || 0).toLocaleString()})`
                        : `Leave empty to use base deal price · % is ${calcMode === "discount" ? "off Menu Price" : "markup on Cost"}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { key: "dineIn", label: "Dine In", Icon: UtensilsCrossed, price: dineInPrice, setPrice: setDineInPrice, pct: dineInPct, setPct: setDineInPct },
                      { key: "takeAway", label: "Take Away", Icon: ShoppingBag, price: takeAwayPrice, setPrice: setTakeAwayPrice, pct: takeAwayPct, setPct: setTakeAwayPct },
                      { key: "delivery", label: "Delivery", Icon: Truck, price: deliveryPrice, setPrice: setDeliveryPrice, pct: deliveryPct, setPct: setDeliveryPct },
                      { key: "foodpanda", label: "Foodpanda", Icon: ShoppingBag, price: foodpandaPrice, setPrice: setFoodpandaPrice, pct: foodpandaPct, setPct: setFoodpandaPct },
                    ].map((ch) => (
                      <div key={ch.key} className="space-y-1.5">
                        <Label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                          <ch.Icon className="h-3 w-3" /> {ch.label}
                        </Label>
                        {effectivePriceMode === "amount" ? (
                          <Input
                            type="number" min={0}
                            placeholder={`Default (${dealPrice || 0})`}
                            value={ch.price ?? ""}
                            onChange={(e) => ch.setPrice(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                            className="h-9 text-xs font-mono"
                          />
                        ) : (
                          <div className="relative">
                            <Input
                              type="number" min={0} max={100}
                              placeholder="Default (0%)"
                              value={ch.pct}
                              onChange={(e) => applyChannelPercent(e.target.value, ch.setPct, ch.setPrice)}
                              className="h-9 text-xs font-mono pr-6"
                            />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-muted-foreground">
                              %
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

              </CardContent>
            </Card>
          )}

          {/* SECTION 3B: Discount Scope (Percentage Mode) */}
          {dealType === "percentage" && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <CardTitle className="text-sm font-semibold text-foreground">
                  3. Applicable Scope
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-6">
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <Label className="text-xs font-bold text-foreground">
                      Applies To Categories & Items <span className="text-destructive">*</span>
                    </Label>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs",
                        discountScopeItems.length > 0 && "border-primary/50 text-primary"
                      )}
                    >
                      {discountScopeItems.length} item{discountScopeItems.length !== 1 ? "s" : ""} in scope
                    </Badge>
                  </div>

                  {/* Whole-category toggles — the bulk path */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Entire Categories
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {foodCategories.map((c) => {
                        const selected = applicableCategoryIds.includes(c.id);
                        const count = menuItems.filter((m) => m.categoryId === c.id).length;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleApplicableCategory(c.id)}
                            className={cn(
                              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer select-none",
                              selected
                                ? "bg-primary text-primary-foreground border-primary shadow-xs"
                                : "bg-muted/30 border-border text-foreground hover:border-primary/40 hover:bg-muted/60"
                            )}
                          >
                            {selected ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Layers className="h-3.5 w-3.5 shrink-0 opacity-50" />
                            )}
                            <span>{c.name}</span>
                            <span className={cn(
                              "text-xs font-mono px-1 rounded",
                              selected ? "bg-primary-foreground/20" : "bg-muted-foreground/10 text-muted-foreground"
                            )}>
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Individually-named items */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Or Specific Individual Items
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={addScopeItemRow}
                        className="h-7 text-xs gap-1.5 font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Item
                      </Button>
                    </div>

                    {scopeItemRows.length === 0 ? (
                      <div className="text-center py-8 border border-dashed border-border/60 rounded-lg bg-muted/10">
                        <p className="text-xs text-muted-foreground">
                          {applicableCategoryIds.length > 0
                            ? "Whole categories selected above. Add single items here only to widen the scope further."
                            : "No individual items added — pick whole categories above, or add items one by one."}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {/* Header row */}
                        <div className="hidden gap-2 px-3 pb-1 text-xs font-medium text-muted-foreground sm:grid" style={{ gridTemplateColumns: SCOPE_ROW_GRID }}>
                          <span>Category</span>
                          <span>Menu Item</span>
                          <span>Size / Variant</span>
                          <span className="text-right">Price</span>
                          <span className="text-right">After {discountPercent || 0}%</span>
                          <span />
                        </div>

                        <div className="space-y-1.5">
                          {scopeItemRows.map((row, idx) => {
                            const selectedItem = menuItems.find((m) => m.id === row.itemId);
                            const activeCategoryId = selectedItem?.categoryId ?? row.categoryId;
                            const takenElsewhere = new Set(
                              scopeItemRows.filter((_, i) => i !== idx).map((r) => r.itemId).filter(Boolean)
                            );
                            const itemChoices = menuItems.filter(
                              (m) =>
                                !takenElsewhere.has(m.id) &&
                                (!activeCategoryId || m.categoryId === activeCategoryId)
                            );
                            const scopePrices = (selectedItem?.variants?.length ?? 0) > 0
                              ? selectedItem!.variants.map((v) => Number(v.price ?? selectedItem!.price ?? 0))
                              : [Number(selectedItem?.price || 0)];
                            const minPrice = Math.min(...scopePrices);
                            const maxPrice = Math.max(...scopePrices);
                            const pctOff = Math.min(100, Math.max(0, discountPercent || 0)) / 100;
                            const sizeCount = selectedItem?.variants?.length ?? 0;
                            const money = (n: number) => Math.round(n).toLocaleString();
                            const priceLabel = minPrice === maxPrice
                              ? `Rs. ${money(minPrice)}`
                              : `Rs. ${money(minPrice)}–${money(maxPrice)}`;
                            const afterLabel = minPrice === maxPrice
                              ? `Rs. ${money(minPrice * (1 - pctOff))}`
                              : `Rs. ${money(minPrice * (1 - pctOff))}–${money(maxPrice * (1 - pctOff))}`;
                            const redundant =
                              !!selectedItem?.categoryId &&
                              applicableCategoryIds.includes(selectedItem.categoryId);

                            return (
                              <div
                                key={idx}
                                className={cn(
                                  "item-row scope-row grid gap-2 items-center px-3 py-2.5 rounded-lg border bg-background transition-colors",
                                  redundant
                                    ? "border-destructive/40 bg-destructive/[0.04]"
                                    : "border-border/60 hover:bg-muted/20"
                                )}
                                style={{ "--cols": SCOPE_ROW_GRID } as React.CSSProperties}
                              >
                                {/* Category filter */}
                                <Select
                                  value={activeCategoryId || "all"}
                                  onValueChange={(val) =>
                                    updateScopeRowCategory(idx, val === "all" ? "" : val)
                                  }
                                >
                                  <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                    <SelectValue placeholder="All categories" />
                                  </SelectTrigger>
                                  <SelectContent className="max-h-60">
                                    <SelectItem value="all" className="text-xs">All Categories</SelectItem>
                                    {foodCategories.map((c) => (
                                      <SelectItem key={c.id} value={c.id} className="text-xs">
                                        {c.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>

                                {/* Item select */}
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[10px] font-mono text-muted-foreground shrink-0 w-4 text-right">{idx + 1}.</span>
                                  <Select
                                    value={row.itemId}
                                    onValueChange={(val) => updateScopeRowItem(idx, val)}
                                  >
                                    <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                      <SelectValue placeholder="Select item…" />
                                    </SelectTrigger>
                                    <SelectContent className="max-h-60">
                                      {itemChoices.length === 0 ? (
                                        <div className="px-2 py-3 text-xs text-muted-foreground text-center">
                                          No items left in this category
                                        </div>
                                      ) : (
                                        itemChoices.map((item) => (
                                          <SelectItem key={item.id} value={item.id} className="text-xs">
                                            {item.name}
                                          </SelectItem>
                                        ))
                                      )}
                                    </SelectContent>
                                  </Select>
                                </div>

                                {/* Size / Variant */}
                                <div className="min-w-0">
                                  {!row.itemId ? (
                                    <span className="text-xs text-muted-foreground px-1">—</span>
                                  ) : sizeCount > 1 ? (
                                    <Badge variant="secondary" className="text-xs px-1.5 py-0 font-normal">
                                      All {sizeCount} sizes
                                    </Badge>
                                  ) : (
                                    <span className="text-xs text-muted-foreground px-1 truncate block">
                                      {selectedItem?.variants?.[0]?.name ?? "—"}
                                    </span>
                                  )}
                                </div>

                                {/* Price before */}
                                <span className="text-xs font-mono text-muted-foreground text-right line-through">
                                  {row.itemId ? priceLabel : "—"}
                                </span>

                                {/* Price after the discount */}
                                <span className="text-xs font-mono font-bold text-primary text-right">
                                  {row.itemId ? afterLabel : "—"}
                                </span>

                                {/* Delete */}
                                <Button aria-label="Delete"
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => removeScopeItemRow(idx)}
                                  className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>

                        {scopeItemRows.some((r) => {
                          const it = menuItems.find((m) => m.id === r.itemId);
                          return !!it?.categoryId && applicableCategoryIds.includes(it.categoryId);
                        }) && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1.5 px-3 pt-1">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            Highlighted rows are already covered by a category selected above — they change nothing.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* SECTION 4: Pricing & Cost Breakdown (Percentage Mode) */}
          {dealType === "percentage" && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <CardTitle className="text-sm font-semibold text-foreground">
                  4. Pricing & Cost Breakdown
                </CardTitle>
              </CardHeader>

              <CardContent className="p-5 space-y-5">
                {discountImpact.itemCount === 0 ? (
                  <div className="text-center py-10 space-y-2 border-2 border-dashed border-border/60 rounded-xl bg-muted/10">
                    <div className="w-12 h-12 rounded-full bg-muted/60 flex items-center justify-center mx-auto">
                      <Percent className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">Nothing in scope yet</p>
                    <p className="text-xs text-muted-foreground">
                      Pick a category or some items above to see what this discount costs you
                    </p>
                  </div>
                ) : (
                <>
                {/* ── ROW 1 · AT MENU PRICE (baseline, informational) ── */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">At Regular Menu Price</p>
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                    {/* Total Cost */}
                    <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                          Total Cost
                        </span>
                        {discountImpact.hasCost ? (
                          <Badge variant="secondary" className="text-[11px] px-1.5 py-0">Recipe Cost</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[11px] text-muted-foreground px-1.5 py-0">No Recipe</Badge>
                        )}
                      </div>
                      <div>
                        <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                          {discountImpact.hasCost
                            ? moneyRange(discountImpact.minCost, discountImpact.maxCost)
                            : "—"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                          {discountImpact.hasCost
                            ? "Cheapest → priciest item in scope"
                            : "Set recipes in Menu Items for live cost"}
                        </p>
                      </div>
                    </div>

                    {/* Total Selling Price */}
                    <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        Total Selling Price
                      </span>
                      <div>
                        <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                          {moneyRange(discountImpact.minBefore, discountImpact.maxBefore)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                          Standalone menu retail value
                        </p>
                      </div>
                    </div>

                    {/* Total Profit % at menu price */}
                    <div className="sm:col-span-2 rounded-xl border border-border/70 bg-muted/25 p-4 flex flex-col justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        Total Profit %
                      </span>
                      <div>
                        <p className="text-xl font-semibold font-mono text-foreground tracking-tight">
                          {discountImpact.avgMenuMargin != null ? `${discountImpact.avgMenuMargin}%` : "—"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                          {discountImpact.avgMenuMargin != null
                            ? "Margin before any deal discount"
                            : "Set recipes in Menu Items for live margin"}
                        </p>
                      </div>
                    </div>

                  </div>
                </div>

                {/* ── ROW 2 · THIS DEAL (the decision, updates live) ── */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-primary">This Deal</p>
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">

                    {/* Deal Price — what the customer actually pays, per item */}
                    <div className="sm:col-span-3 rounded-xl border border-primary bg-primary/[0.06] p-4 flex flex-col justify-between gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-primary">
                          Deal Price
                        </span>
                        {((discountPercent || 0) > 0 || Number(limits.itemOff) > 0) && (
                          <span className="text-xs font-bold text-primary px-2 py-0.5 rounded bg-primary/10">
                            {Number(limits.itemOff) > 0 ? `Rs. ${limits.itemOff}` : `${discountPercent}%`} OFF
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-xl font-semibold font-mono text-primary tracking-tight">
                          {moneyRange(discountImpact.minAfter, discountImpact.maxAfter)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-tight">
                          {discountImpact.maxSave > 0
                            ? `Customer saves ${moneyRange(discountImpact.minSave, discountImpact.maxSave)}`
                            : "Customer pays at POS & Web"}
                        </p>
                      </div>
                    </div>

                    {/* Deal Profit % */}
                    <div className={cn(
                      "sm:col-span-3 rounded-xl border p-4 flex flex-col justify-between gap-2 transition-all",
                      discountImpact.avgMargin != null && discountImpact.avgMargin > 0
                        ? "border-border/70 bg-muted/25"
                        : "border-border/70 bg-muted/25"
                    )}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={cn(
                          "text-xs font-semibold flex items-center gap-1.5",
                          discountImpact.avgMargin != null && discountImpact.avgMargin > 0
                            ? "text-foreground"
                            : "text-muted-foreground"
                        )}>
                          Deal Profit %
                        </span>
                        {discountImpact.belowCost.length > 0 && (
                          <span className="text-xs font-semibold text-destructive px-2 py-0.5 rounded bg-destructive/10 shrink-0">
                            {discountImpact.belowCost.length} at a loss
                          </span>
                        )}
                      </div>
                      <div>
                        {discountImpact.avgMargin != null ? (
                          <>
                            <p className={cn(
                              "text-xl font-semibold font-mono tracking-tight",
                              discountImpact.avgMargin > 0
                                ? "text-foreground"
                                : "text-destructive"
                            )}>
                              {discountImpact.avgMargin}%
                            </p>
                            <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">
                              Across {discountImpact.pricedUnits} of {discountImpact.unitCount} with a recipe cost
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-xl font-semibold font-mono text-muted-foreground/75">—</p>
                            <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">
                              Set recipes in Menu Items for live margin
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                  </div>
                </div>

                {/* What the ladder above is averaged over — the one figure a
                    percentage deal has that a bundle does not, kept below the
                    ladder the way Buy X Get Y keeps its giveaway list. */}
                <div className="rounded-xl border border-border/70 bg-muted/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Items In Scope</p>
                  <p className="text-xs font-mono text-foreground/90">
                    {[
                      `${discountImpact.itemCount} item${discountImpact.itemCount !== 1 ? "s" : ""}`,
                      discountImpact.unitCount !== discountImpact.itemCount
                        ? `${discountImpact.unitCount} sizes`
                        : null,
                      applicableCategoryIds.length > 0
                        ? `${applicableCategoryIds.length} categor${applicableCategoryIds.length !== 1 ? "ies" : "y"}`
                        : null,
                      applicableItemIds.length > 0
                        ? `${applicableItemIds.length} named item${applicableItemIds.length !== 1 ? "s" : ""}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                {/* The one thing worth blocking on: selling under cost */}
                {discountImpact.belowCost.length > 0 && (
                  <div className="rounded-xl border border-destructive/40 bg-destructive/[0.04] overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-destructive/20 bg-destructive/[0.04]">
                      <p className="text-xs font-bold text-destructive flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {discountImpact.belowCost.length} of {discountImpact.unitCount} sell below cost at {discountPercent}%
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        Lower the discount, or drop these from the scope above
                      </span>
                    </div>

                    <div className="px-4 py-3 space-y-1.5">
                      {/* Column header — keeps the numbers readable as a table, not a
                          name on one edge and a price on the other. */}
                      <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,3.75rem)] items-center gap-2 sm:grid-cols-[1fr_84px_84px_84px] sm:gap-3">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Item</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground text-right">Sells At</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground text-right">Costs</span>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground text-right">Loss</span>
                      </div>

                      {discountImpact.belowCost.slice(0, 6).map((u, i) => (
                        <div
                          key={`${u.name}-${i}`}
                          className="grid grid-cols-[minmax(0,1fr)_repeat(3,3.75rem)] items-center gap-2 text-[11px] font-mono sm:grid-cols-[1fr_84px_84px_84px] sm:gap-3"
                        >
                          <span className="text-foreground/90 truncate" title={u.name}>{u.name}</span>
                          <span className="text-right text-foreground/80">Rs. {Math.round(u.after).toLocaleString()}</span>
                          <span className="text-right text-muted-foreground">Rs. {Math.round(u.cost).toLocaleString()}</span>
                          <span className="text-right font-bold text-destructive">
                            −Rs. {Math.round(u.loss).toLocaleString()}
                          </span>
                        </div>
                      ))}

                      {discountImpact.belowCost.length > 6 && (
                        <p className="text-[10px] text-muted-foreground pt-1 border-t border-destructive/15 mt-1">
                          + {discountImpact.belowCost.length - 6} more below cost
                        </p>
                      )}
                    </div>
                  </div>
                )}

                </>
                )}

                {/* ── ROW 3 · SET DISCOUNT RATE — the input the ladder above reacts
                    to, in the same card and the same place a Fixed Bundle puts its
                    deal price. Outside the empty-state branch, so the rate can be
                    set before anything is in scope. ── */}
                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Label className="text-xs font-bold text-foreground uppercase tracking-wide">
                      Set Discount Rate <span className="text-destructive">*</span>
                    </Label>
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4">
                    {/* Main input */}
                    <div className="space-y-1 w-full sm:w-56 shrink-0">
                      <div className="relative">
                        <Input
                          type="number"
                          min={1}
                          max={100}
                          placeholder="e.g. 10"
                          value={discountPercent || ""}
                          onChange={(e) =>
                            setDiscountPercent(
                              Math.min(100, Math.max(0, Number(e.target.value)))
                            )
                          }
                          className="h-11 text-base font-semibold font-mono border-primary/50 bg-primary/[0.02] pr-9"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono">
                          %
                        </span>
                      </div>
                    </div>

                    {/* Presets — the same secondary-control slot the Fixed Bundle
                        uses for its percent basis buttons. */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted-foreground block">Common rates</span>
                      <div className="flex flex-wrap gap-1.5">
                        {PERCENT_PRESETS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setDiscountPercent(p)}
                            className={cn(
                              "text-[11px] font-bold px-2.5 py-1.5 rounded-md transition-all",
                              discountPercent === p
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "bg-muted/40 hover:bg-muted text-muted-foreground"
                            )}
                          >
                            {p}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* "Rs. off each item" has no percentage for a channel to override. */}
                {Number(limits.itemOff) > 0 ? (
                  <p className="text-xs text-muted-foreground">Rs. {limits.itemOff} off each item is set under "Limits and eligibility", so the percentage above and channel overrides don't apply.</p>
                ) : renderChannelPercentOverrides(
                  "Channel Discount Overrides",
                  Math.round(discountPercent || 0),
                  `Leave empty to use the base discount (${Math.round(discountPercent || 0)}%)`
                )}
              </CardContent>
            </Card>
          )}

          {/* SECTION 3C: Buy X Get Y Configuration */}
          {dealType === "buy_x_get_y" && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <CardTitle className="text-sm font-semibold text-foreground">
                  3. Buy X Get Y Configuration
                </CardTitle>
              </CardHeader>

              <CardContent className="p-5 space-y-4">
                {BOGO_SIDES.map((side) => {
                  const rows = side.key === "buy" ? buyRows : getRows;
                  const setRows = side.key === "buy" ? setBuyRows : setGetRows;
                  const mode = side.key === "buy" ? buyMode : getMode;
                  const setMode = side.key === "buy" ? setBuyMode : setGetMode;
                  const groups = side.key === "buy" ? buyGroups : getGroups;
                  const setGroups = side.key === "buy" ? setBuyGroups : setGetGroups;
                  const SideIcon = side.icon;
                  const filledCount =
                    mode === "fixed" ? rows.filter((r) => r.itemId).length : groups.filter((g) => g.choices.length > 0).length;

                  return (
                    <div
                      key={side.key}
                      className={cn(
                        "rounded-xl border overflow-hidden",
                        side.key === "get"
                          ? "border-border/70 bg-muted/20"
                          : "border-border/60 bg-muted/10"
                      )}
                    >
                      {/* Side header */}
                      <div
                        className={cn(
                          "flex items-center justify-between gap-3 px-3 py-2.5 border-b",
                          side.key === "get"
                            ? "border-border/60 bg-muted/40"
                            : "border-border/50 bg-muted/20"
                        )}
                      >
                        <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <SideIcon className="h-4 w-4 text-muted-foreground" />
                          {side.title}
                        </p>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-xs font-mono px-1.5 py-0 shrink-0",
                            side.key === "get" && "border-border text-muted-foreground"
                          )}
                        >
                          {filledCount} item{filledCount !== 1 ? "s" : ""}
                        </Badge>
                      </div>

                      {/* Fixed vs. Customizable */}
                      <div className="px-3 pt-3">
                        <div className="inline-flex rounded-md border border-border overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setMode("fixed")}
                            className={cn(
                              "px-3 h-8 text-xs font-semibold transition-colors",
                              mode === "fixed" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:bg-muted/50"
                            )}
                          >
                            Fixed Items
                          </button>
                          <button
                            type="button"
                            onClick={() => setMode("customizable")}
                            className={cn(
                              "px-3 h-8 text-xs font-semibold transition-colors border-l border-border",
                              mode === "customizable" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:bg-muted/50"
                            )}
                          >
                            Customer Chooses
                          </button>
                        </div>
                      </div>

                      {mode === "fixed" && (
                      <div className="p-3 space-y-2">
                        {/* Header row */}
                        <div className="hidden gap-2 px-3 pb-1 text-xs font-medium text-muted-foreground sm:grid" style={{ gridTemplateColumns: ITEM_ROW_GRID }}>
                          <span>Category</span>
                          <span>Menu Item</span>
                          <span>Size / Variant</span>
                          <span className="text-right">Cost</span>
                          <span className="text-right">Selling</span>
                          <span className="text-center">Qty</span>
                          <span />
                        </div>

                        <div className="space-y-1.5">
                          {rows.map((row, idx) => {
                            const selectedItem = menuItems.find((m) => m.id === row.itemId);
                            const activeCategoryId = selectedItem?.categoryId ?? row.categoryId;
                            const itemChoices = activeCategoryId
                              ? menuItems.filter((m) => m.categoryId === activeCategoryId)
                              : menuItems;
                            const variants = selectedItem?.variants || [];
                            let unitPrice = Number(selectedItem?.price || 0);
                            if (row.variantId) {
                              const v = variants.find((vr) => vr.id === row.variantId);
                              if (v && v.price != null) unitPrice = Number(v.price);
                            }
                            const unitCost = row.itemId ? getItemCost(row.itemId, row.variantId) : 0;

                            return (
                              <div
                                key={idx}
                                className="item-row grid gap-2 items-center px-3 py-2.5 rounded-lg border border-border/60 bg-background hover:bg-muted/20 transition-colors"
                                style={{ "--cols": ITEM_ROW_GRID } as React.CSSProperties}
                              >
                                {/* Category filter */}
                                <Select
                                  value={activeCategoryId || "all"}
                                  onValueChange={(val) =>
                                    updateBogoCategory(setRows, idx, val === "all" ? "" : val)
                                  }
                                >
                                  <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                    <SelectValue placeholder="All categories" />
                                  </SelectTrigger>
                                  <SelectContent className="max-h-60">
                                    <SelectItem value="all" className="text-xs">All Categories</SelectItem>
                                    {foodCategories.map((c) => (
                                      <SelectItem key={c.id} value={c.id} className="text-xs">
                                        {c.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>

                                {/* Item select */}
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[10px] font-mono text-muted-foreground shrink-0 w-4 text-right">
                                    {idx + 1}.
                                  </span>
                                  <Select
                                    value={row.itemId}
                                    onValueChange={(val) => updateBogoItem(setRows, idx, val)}
                                  >
                                    <SelectTrigger className="h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1">
                                      <SelectValue placeholder="Select item…" />
                                    </SelectTrigger>
                                    <SelectContent className="max-h-60">
                                      {itemChoices.length === 0 ? (
                                        <div className="px-2 py-3 text-xs text-muted-foreground text-center">
                                          No items in this category
                                        </div>
                                      ) : (
                                        itemChoices.map((item) => (
                                          <SelectItem key={item.id} value={item.id} className="text-xs">
                                            {item.name}
                                          </SelectItem>
                                        ))
                                      )}
                                    </SelectContent>
                                  </Select>
                                </div>

                                {/* Size */}
                                <div>
                                  {variants.length > 0 ? (
                                    <Select
                                      value={row.variantId || undefined}
                                      onValueChange={(val) => patchBogoRow(setRows, idx, { variantId: val })}
                                    >
                                      <SelectTrigger
                                        className={cn(
                                          "h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1",
                                          !row.variantId && "ring-1 ring-destructive/50"
                                        )}
                                      >
                                        <SelectValue placeholder="Pick size…" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {variants.map((v) => (
                                          <SelectItem key={v.id} value={v.id} className="text-xs">
                                            {v.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  ) : (
                                    <span className="text-xs text-muted-foreground px-1">—</span>
                                  )}
                                </div>

                                {/* Line cost */}
                                <span className="text-xs font-mono text-muted-foreground text-right">
                                  {unitCost > 0 ? `Rs. ${(unitCost * row.qty).toLocaleString()}` : "—"}
                                </span>

                                {/* Line selling price */}
                                <span
                                  className={cn(
                                    "text-xs font-mono font-semibold text-right",
                                    side.key === "get"
                                      ? "text-foreground"
                                      : "text-foreground"
                                  )}
                                >
                                  {row.itemId ? `Rs. ${(unitPrice * row.qty).toLocaleString()}` : "—"}
                                </span>

                                {/* Qty stepper */}
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => updateBogoQty(setRows, idx, row.qty - 1)}
                                    className="w-6 h-6 rounded-md bg-muted hover:bg-primary/10 hover:text-primary text-foreground flex items-center justify-center font-semibold text-sm leading-none transition-colors"
                                  >
                                    −
                                  </button>
                                  <span className="w-6 text-center text-xs font-mono font-bold">{row.qty}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateBogoQty(setRows, idx, row.qty + 1)}
                                    className="w-6 h-6 rounded-md bg-muted hover:bg-primary/10 hover:text-primary text-foreground flex items-center justify-center font-semibold text-sm leading-none transition-colors"
                                  >
                                    +
                                  </button>
                                </div>

                                {/* Delete */}
                                <Button aria-label="Delete"
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => removeBogoRow(setRows, idx)}
                                  className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-between px-3 pt-2 border-t border-border/50 mt-1">
                          <span className="text-xs text-muted-foreground">{side.hint}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => addBogoRow(setRows)}
                            className="h-7 text-xs gap-1.5 font-semibold"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add Item
                          </Button>
                        </div>
                      </div>
                      )}

                      {mode === "customizable" && (
                        <div className="p-3 space-y-3">
                          <p className="text-xs text-muted-foreground">
                            {side.key === "buy"
                              ? "Define option group(s) the customer chooses their purchase from"
                              : "Define option group(s) the customer chooses their free item from"}
                          </p>
                          {groups.map((group, gIdx) => (
                            <div key={group.id} className="rounded-xl border border-border/60 bg-muted/10 overflow-hidden">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 bg-muted/20">
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <span className="h-6 w-6 rounded-lg bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center shrink-0">
                                    #{gIdx + 1}
                                  </span>
                                  <Input
                                    value={groupLabel(group)}
                                    onChange={(e) => updateGroupLabel(setGroups, group.id, e.target.value)}
                                    placeholder={side.key === "buy" ? "e.g. Choose a Pizza" : "e.g. Choose a Dessert"}
                                    className="h-8 text-xs font-semibold max-w-sm"
                                  />
                                </div>
                                <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                                  <div className="flex items-center gap-1.5">
                                    <Label className="text-xs text-muted-foreground font-medium whitespace-nowrap">
                                      {side.key === "buy" ? "Customer Buys:" : "Customer Gets:"}
                                    </Label>
                                    <Input
                                      type="number"
                                      min={1}
                                      value={group.maxSelections}
                                      onChange={(e) => updateGroupMax(setGroups, group.id, Number(e.target.value))}
                                      className="h-8 w-16 text-xs text-center font-bold"
                                    />
                                  </div>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removeOptionGroup(setGroups, group.id)}
                                    className="h-8 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove
                                  </Button>
                                </div>
                              </div>

                              <div className="px-3 pt-3">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setCategoryPickerTarget(
                                      categoryPickerTarget && typeof categoryPickerTarget === "object" && categoryPickerTarget.kind === "bogo" && categoryPickerTarget.groupId === group.id
                                        ? null
                                        : { kind: "bogo", side: side.key, groupId: group.id }
                                    )
                                  }
                                  className="h-7 text-xs gap-1.5 font-semibold"
                                >
                                  <ListPlus className="h-3.5 w-3.5" /> Bulk Add From Category
                                </Button>
                              </div>
                              {typeof categoryPickerTarget === "object" && categoryPickerTarget?.kind === "bogo" && categoryPickerTarget.side === side.key && categoryPickerTarget.groupId === group.id && (
                                <div className="px-3 pt-3">
                                  <CategoryVariantPicker
                                    categories={foodCategories}
                                    menuItems={menuItems}
                                    existingKeys={new Set(group.choices.map((c) => `${c.itemId}:${c.variantId ?? ""}`))}
                                    onAdd={(picks) => {
                                      addChoiceRowsBulk(setGroups, group.id, picks);
                                      setCategoryPickerTarget(null);
                                    }}
                                    onClose={() => setCategoryPickerTarget(null)}
                                  />
                                </div>
                              )}

                              <div className="p-3 space-y-1.5">
                                {group.choices.length > 0 && (
                                  <div className="hidden gap-2 px-3 pb-1 text-xs font-medium text-muted-foreground sm:grid" style={{ gridTemplateColumns: ITEM_ROW_GRID_NO_QTY }}>
                                    <span>Category</span>
                                    <span>Menu Item</span>
                                    <span>Size / Variant</span>
                                    <span className="text-right">Cost</span>
                                    <span className="text-right">Selling</span>
                                    <span />
                                  </div>
                                )}

                                {group.choices.map((choice, cIdx) => {
                                  const selectedItem = menuItems.find((m) => m.id === choice.itemId);
                                  const variants = selectedItem?.variants || [];
                                  const unitCost = choice.itemId ? getItemCost(choice.itemId, choice.variantId) : 0;
                                  return (
                                    <div
                                      key={cIdx}
                                      className="item-row grid gap-2 items-center px-3 py-2 rounded-lg border border-border/60 bg-background"
                                      style={{ "--cols": ITEM_ROW_GRID_NO_QTY } as React.CSSProperties}
                                    >
                                      <span className="text-xs text-muted-foreground truncate">
                                        {selectedItem?.category?.name ?? "—"}
                                      </span>
                                      <span className="text-xs font-medium text-foreground truncate">
                                        {selectedItem?.name ?? "Item not found"}
                                      </span>
                                      <div>
                                        {variants.length > 0 ? (
                                          <Select
                                            value={choice.variantId || undefined}
                                            onValueChange={(val) => updateChoiceVariant(setGroups, group.id, cIdx, val)}
                                          >
                                            <SelectTrigger
                                              className={cn(
                                                "h-8 text-xs border-0 bg-muted/30 hover:bg-muted/50 focus:ring-1",
                                                !choice.variantId && "ring-1 ring-destructive/50"
                                              )}
                                            >
                                              <SelectValue placeholder="Pick size…" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {variants.map((v) => (
                                                <SelectItem key={v.id} value={v.id} className="text-xs">{v.name}</SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <span className="text-xs text-muted-foreground px-1">—</span>
                                        )}
                                      </div>
                                      <span className="text-xs font-mono text-muted-foreground text-right">
                                        {unitCost > 0 ? `Rs. ${unitCost.toLocaleString()}` : "—"}
                                      </span>
                                      <span className="text-xs font-mono font-semibold text-foreground text-right">
                                        {selectedItem ? `Rs. ${Number(selectedItem.price || 0).toLocaleString()}` : "—"}
                                      </span>
                                      <Button aria-label="Delete"
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => removeChoiceRow(setGroups, group.id, cIdx)}
                                        className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </div>
                                  );
                                })}
                                {group.choices.length === 0 && (
                                  <p className="text-xs text-muted-foreground text-center py-3">No options yet — bulk add from a category above</p>
                                )}
                              </div>
                            </div>
                          ))}

                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => addOptionGroup(setGroups)}
                            className="text-xs gap-1.5 font-semibold"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add Option Group
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* SECTION 3: Promo Code / Minimum Spend Configuration — neither format
              has items/bundle, so there is no row table and no cost/selling
              ladder. */}
          {(dealType === "promo_code" || dealType === "min_spend") && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20">
                <CardTitle className="text-sm font-semibold uppercase tracking-wider text-foreground flex items-center gap-2">
                  <Ticket className="h-4 w-4 text-muted-foreground" />
                  3. {dealType === "promo_code" ? "Promo Code" : "Minimum Spend"} Configuration
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-5">
                {dealType === "promo_code" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="promo-code" className="text-xs font-semibold text-foreground">
                      Code Customers Enter *
                    </Label>
                    <Input
                      id="promo-code"
                      value={code}
                      onChange={(e) => handleCodeChange(e.target.value)}
                      placeholder="e.g. OVEN20"
                      className="h-9 text-sm font-mono uppercase max-w-xs"
                      maxLength={20}
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="min-spend" className="text-xs font-semibold text-foreground">
                      Minimum Order Amount (Rs.) *
                    </Label>
                    <Input
                      id="min-spend"
                      type="number"
                      min={1}
                      value={minSpend}
                      onChange={(e) => setMinSpend(e.target.value)}
                      placeholder="e.g. 2500"
                      className="h-9 text-sm max-w-xs"
                    />
                  </div>
                )}

                {dealType === "promo_code" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="promo-min-spend" className="text-xs font-semibold text-foreground">
                      Minimum Order Amount (Rs.) <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="promo-min-spend"
                      type="number"
                      min={0}
                      value={minSpend}
                      onChange={(e) => setMinSpend(e.target.value)}
                      placeholder="e.g. 2000"
                      className="h-9 text-sm max-w-xs"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      The code only works when the order's items total at least this much, before any discount. Empty means any order.
                    </p>
                  </div>
                )}

                {/* Value — Rs./% shared toggle, same pattern as every other
                    amount-or-percent input group in this form. Both Promo
                    Code and Minimum Spend may use either. */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Discount Value *</Label>
                  <div className="flex items-center gap-2 max-w-xs">
                    <div className="flex rounded-md border border-border overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setOrderDiscountValueMode("flat")}
                        className={cn(
                          "px-2.5 h-9 text-xs font-semibold transition-colors",
                          orderDiscountValueMode === "flat" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:bg-muted/50"
                        )}
                      >
                        Rs.
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderDiscountValueMode("percent")}
                        className={cn(
                          "px-2.5 h-9 text-xs font-semibold transition-colors border-l border-border",
                          orderDiscountValueMode === "percent" ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:bg-muted/50"
                        )}
                      >
                        %
                      </button>
                    </div>
                    {orderDiscountValueMode === "percent" ? (
                      <Input
                        type="number"
                        min={1}
                        max={100}
                        value={orderDiscountPercent}
                        onChange={(e) => setOrderDiscountPercent(e.target.value)}
                        placeholder="e.g. 10"
                        className="h-9 text-sm"
                      />
                    ) : (
                      <Input
                        type="number"
                        min={1}
                        value={flatDiscountAmount}
                        onChange={(e) => setFlatDiscountAmount(e.target.value)}
                        placeholder="e.g. 200"
                        className="h-9 text-sm"
                      />
                    )}
                  </div>
                </div>

                {/* Live preview */}
                <div className="rounded-lg border border-primary bg-primary/[0.06] p-3">
                  <p className="text-xs font-semibold text-foreground">
                    {(() => {
                      const valueLabel =
                        orderDiscountValueMode === "percent"
                          ? `${orderDiscountPercent || "0"}%`
                          : `Rs. ${flatDiscountAmount || "0"}`;
                      return dealType === "promo_code"
                        ? `Code "${code || "..."}" = ${valueLabel} off ${Number(minSpend) > 0 ? `orders of Rs. ${minSpend}+` : "the order"}`
                        : `${valueLabel} off orders of Rs. ${minSpend || "0"}+, applied automatically`;
                    })()}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Outlet Availability — where this deal is offered. Super Admin picks
              any/all branches; every other role is locked to their own. */}
          <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                <MapPin className="h-4 w-4 text-muted-foreground" />
                Outlet Availability
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <DealOutletPicker
                outlets={outlets}
                isSuperAdmin={isSuperAdmin}
                ownOutletId={user?.outletId ?? null}
                value={outletIds}
                onChange={setOutletIds}
              />
            </CardContent>
          </Card>

          {/* Who can use it — everyone, or only members of chosen loyalty tiers. */}
          <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                Who can use it
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              <DealTierPicker value={tiers} onChange={setTiers} canLoadBranchTiers={!isSuperAdmin} />
            </CardContent>
          </Card>

          <DealLimitsCard
            type={dealType}
            value={limits}
            onChange={(patch) => setLimits((l) => ({ ...l, ...patch }))}
            minOrder={minSpend}
            onMinOrder={setMinSpend}
          />

          {/* SECTION 4: Availability & Rules */}
          <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-sm font-semibold text-foreground">
                {validitySectionNumber}. Availability & Rules
              </CardTitle>
            </CardHeader>

            <CardContent className="p-5 space-y-5">

              {/* ── CHANNELS ── */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Channels</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { label: "Dine In", Icon: Utensils, checked: availableDineIn, set: setAvailableDineIn },
                    { label: "Take Away", Icon: ShoppingBasket, set: setAvailableTakeaway, checked: availableTakeaway },
                    { label: "Delivery", Icon: Bike, set: setAvailableDelivery, checked: availableDelivery },
                  ].map((ch) => (
                    <div
                      key={ch.label}
                      className="flex items-center gap-3 rounded-xl border border-border/70 bg-card px-3.5 py-3"
                    >
                      <Switch id={`channel-${ch.label}`} checked={ch.checked} onCheckedChange={ch.set} />
                      <Label htmlFor={`channel-${ch.label}`} className="flex items-center gap-2 cursor-pointer select-none">
                        <ch.Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="text-xs font-semibold text-foreground">{ch.label}</span>
                      </Label>
                    </div>
                  ))}
                </div>
              </div>

              {/* ── DATE RANGE ── */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Date Range</p>
                <div className="rounded-xl border border-border/70 bg-card p-4 shadow-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">Valid From</Label>
                      <DatePicker
                        value={validFrom}
                        onChange={setValidFrom}
                        placeholder="Pick a start date"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-muted-foreground">Valid To</Label>
                      <DatePicker
                        value={alwaysActive ? "" : validTo}
                        onChange={setValidTo}
                        disabled={alwaysActive}
                        min={validFrom}
                        clearable
                        placeholder={alwaysActive ? "No end date" : "Pick an end date"}
                      />
                    </div>

                    <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 h-10">
                      <Switch id="never-expires-switch" checked={alwaysActive} onCheckedChange={setAlwaysActive} />
                      <Label htmlFor="never-expires-switch" className="cursor-pointer select-none">
                        <p className="text-xs font-semibold text-foreground leading-tight">Never Expires</p>
                        <p className="text-[11px] text-muted-foreground leading-none mt-0.5">Runs indefinitely</p>
                      </Label>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── DAYS OF THE WEEK ── */}
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <p className="text-xs font-semibold text-foreground">Days Of The Week</p>
                  <span className={cn(
                    "text-xs font-medium px-2 py-0.5 rounded-full border",
                    activeDays.length === 0 ? "text-destructive border-destructive/30 bg-destructive/10" : "text-muted-foreground border-border bg-muted/30"
                  )}>
                    {activeDays.length === 0
                      ? "Pick at least one day"
                      : `Runs ${activeDaysLabel(activeDays)}`}
                  </span>
                </div>

                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {DAY_SHORT.map((label, day) => {
                      const selected = activeDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() =>
                            setActiveDays((prev) =>
                              prev.includes(day)
                                ? prev.filter((d) => d !== day)
                                : [...prev, day].sort((a, b) => a - b)
                            )
                          }
                          aria-pressed={selected}
                          className={cn(
                            "h-9 min-w-[56px] px-3 rounded-lg text-xs font-semibold border transition-all",
                            selected
                              ? "bg-primary text-primary-foreground border-primary shadow-xs"
                              : "bg-muted/30 border-border text-muted-foreground hover:border-primary/40 hover:bg-muted/60"
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/50">
                    <span className="text-xs text-muted-foreground mr-1 pt-1">Quick set</span>
                    {DAY_PRESETS.map((preset) => {
                      const active =
                        activeDays.length === preset.days.length &&
                        preset.days.every((d) => activeDays.includes(d));
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setActiveDays([...preset.days])}
                          className={cn(
                            "text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all mt-1",
                            active
                              ? "bg-primary text-primary-foreground shadow-xs"
                              : "bg-muted/40 hover:bg-muted text-muted-foreground"
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* ── TIME SLOT ── */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Time Slot</p>
                <div className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-xs">
                  <div className="flex items-center gap-3">
                    <Switch
                      id="happy-hour-switch"
                      checked={hasTimeRestriction}
                      onCheckedChange={setHasTimeRestriction}
                    />
                    <Label htmlFor="happy-hour-switch" className="cursor-pointer select-none">
                      <p className="text-xs font-semibold text-foreground">
                        Happy Hour / Time-Specific Deal
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Limit the deal to set hours (e.g. 4PM–7PM, or 11PM–3AM)
                      </p>
                    </Label>
                  </div>

                  {hasTimeRestriction && (
                    <div className="pt-3 border-t border-border/50 space-y-2 animate-in slide-in-from-top-1">
                      <div className="grid grid-cols-2 gap-4 max-w-md">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium text-muted-foreground">Start Time</Label>
                          <TimePicker value={startTime} onChange={setStartTime} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium text-muted-foreground">End Time</Label>
                          <TimePicker value={endTime} onChange={setEndTime} />
                        </div>
                      </div>
                      {startTime > endTime && (
                        <p className="text-xs text-muted-foreground">
                          Runs past midnight — a {activeDaysLabel(activeDays)} deal stays live into the small hours of the next morning.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Orderable summary pill */}
              <div className="rounded-xl border border-primary/40 bg-primary/[0.04] px-4 py-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs font-semibold text-primary">Orderable
                </span>
                <span className="text-xs font-mono text-foreground/90">
                  {[
                    activeDaysLabel(activeDays),
                    hasTimeRestriction
                      ? `${formatTimeLabel(startTime)} – ${formatTimeLabel(endTime)}`
                      : "all day",
                    alwaysActive
                      ? `from ${formatDateLabel(validFrom)}, never expires`
                      : validTo
                      ? `${formatDateLabel(validFrom)} → ${formatDateLabel(validTo)}`
                      : `from ${formatDateLabel(validFrom)}`,
                  ].join(" · ")}
                </span>
              </div>

            </CardContent>
          </Card>

      <AlertDialog
        open={confirmLeave}
        onOpenChange={(open) => { setConfirmLeave(open); if (!open) setPendingHref(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              {isEdit
                ? "Your changes to this deal have not been saved. Leaving now discards them."
                : "This deal has not been saved. Leaving now discards it."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => navigate(pendingHref ?? "/deals")}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default DealForm;
