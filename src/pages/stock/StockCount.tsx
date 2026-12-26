import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ClipboardCheck, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { cn } from "@/lib/utils";
import { stockService } from "@/services/stock.service";
import { warehouseService, type WarehouseRecord, type WarehouseStockRecord } from "@/services/warehouse.service";

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";

/** Half-typed counts survive a refresh or a closed tablet; one per warehouse, on this device. */
const draftKey = (warehouseId: string) => `ovenisto-stock-count:${warehouseId}`;
const readDraft = (warehouseId: string): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(draftKey(warehouseId)) || "{}"); } catch { return {}; }
};

/** Only digits and one dot, three decimals: what the database keeps. */
const cleanQty = (v: string) => v.replace(/[^\d.]/g, "").replace(/^(\d{0,7})\d*/, "$1").replace(/^(\d*\.\d{0,3}).*$/, "$1");
const isNumber = (v: string | undefined): v is string => !!v && /\d/.test(v);
const qty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });

function warehousesFor(role: string | undefined, outletId: string | null | undefined, all: WarehouseRecord[]) {
  if (role === "Super Admin") return all.filter((w) => w.type === "MAIN");
  const own = all.filter((w) => w.outletId === outletId);
  if (role === "Kitchen Manager") return own.filter((w) => w.type === "KITCHEN");
  if (role === "Store Manager") return own.filter((w) => w.type === "BRANCH");
  return own;
}

export default function StockCount() {
  const { user } = useAuth();
  const { settings } = useData();
  const currency = settings.currency || "Rs.";
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState("");
  const [counts, setCounts] = useState<Record<string, Record<string, string>>>({});
  const [search, setSearch] = useState("");
  const [notes, setNotes] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: all = [], isLoading: loadingWarehouses } = useQuery({ queryKey: ["count-warehouses"], queryFn: () => warehouseService.getAll() });
  const warehouses = useMemo(() => warehousesFor(user?.role, user?.outletId, all), [all, user]);
  const warehouseId = picked || (warehouses.length === 1 ? warehouses[0].id : "");
  const { data: stock = [], isLoading: loadingStock } = useQuery({
    queryKey: ["count-stock", warehouseId], queryFn: () => warehouseService.getStock(warehouseId), enabled: !!warehouseId, staleTime: 0,
  });
  const { data: history = [], isLoading: loadingHistory } = useQuery({ queryKey: ["stock-counts"], queryFn: () => stockService.getStockCounts() });

  const typed = counts[warehouseId] ?? (warehouseId ? readDraft(warehouseId) : {});
  const setCount = (ingredientId: string, value: string) => {
    const next = { ...typed, [ingredientId]: cleanQty(value) };
    if (!next[ingredientId]) delete next[ingredientId];
    setCounts((p) => ({ ...p, [warehouseId]: next }));
    try { localStorage.setItem(draftKey(warehouseId), JSON.stringify(next)); } catch { /* storage full or blocked: the count still saves */ }
  };

  const q = search.trim().toLowerCase();
  const rows = stock.filter((s) => !q || s.ingredient.name.toLowerCase().includes(q));
  const counted = stock.filter((s) => isNumber(typed[s.ingredient.id]));
  const gap = (s: WarehouseStockRecord) => Math.round((Number(typed[s.ingredient.id]) - Number(s.currentStock)) * 1000) / 1000;
  const value = (s: WarehouseStockRecord) => gap(s) * Number(s.ingredient.purchasePrice ?? 0);
  const missing = counted.reduce((sum, s) => sum + Math.min(0, value(s)), 0);
  const extra = counted.reduce((sum, s) => sum + Math.max(0, value(s)), 0);
  const money = (n: number) => `${currency} ${Math.round(Math.abs(n)).toLocaleString()}`;

  const save = async () => {
    setSaving(true);
    try {
      const out = await stockService.saveStockCount({
        warehouseId, notes: notes.trim() || undefined,
        items: counted.map((s) => ({ ingredientId: s.ingredient.id, countedQty: Number(typed[s.ingredient.id]) })),
      });
      localStorage.removeItem(draftKey(warehouseId));
      setCounts((p) => ({ ...p, [warehouseId]: {} }));
      setNotes("");
      for (const key of ["count-stock", "stock-counts"]) queryClient.invalidateQueries({ queryKey: [key] });
      toast.success(`${out.reference} saved. Stock now matches your count`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the count");
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader icon={<ClipboardCheck className="h-5 w-5" />} title="Stock count" subtitle="Count what is on the shelf. Stock is set to your count and the difference goes to Net Profit." />

      <Card className={cn("shadow-sm", rise)}>
        <CardContent className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Warehouse</Label>
              <Select value={warehouseId} onValueChange={setPicked}>
                <SelectTrigger aria-label="Warehouse"><SelectValue placeholder={loadingWarehouses ? "Loading..." : "Pick a warehouse"} /></SelectTrigger>
                <SelectContent>{warehouses.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="count-search">Find an ingredient</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="count-search" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} disabled={!warehouseId} />
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Count when the kitchen is quiet: anything sold between counting and saving shows as extra. Leave a box empty for what you did not count.</p>

          {!warehouseId ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{!loadingWarehouses && warehouses.length === 0 ? "There is no warehouse for you to count." : "Pick a warehouse to start."}</p>
          ) : loadingStock ? (
            <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{q ? "Nothing matches your search." : "This warehouse has no stock yet."}</p>
          ) : (
            <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
              {rows.map((s) => {
                const id = s.ingredient.id, unit = s.ingredient.unit?.symbol || s.ingredient.unit?.name || "";
                const done = isNumber(typed[id]), g = done ? gap(s) : 0;
                return (
                  <li key={id} className="flex items-center gap-3 px-3 py-2 transition-colors duration-150 hover:bg-muted/30">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.ingredient.name}</p>
                      <p className="text-xs text-muted-foreground">System: {qty(Number(s.currentStock))} {unit}</p>
                    </div>
                    {done && (
                      <p className={cn("shrink-0 text-right text-xs font-semibold tabular-nums", g < 0 ? "text-destructive" : g > 0 ? "text-info" : "text-success")}>
                        {g === 0 ? "Matches" : `${qty(Math.abs(g))} ${unit} ${g < 0 ? "missing" : "extra"}`}
                      </p>
                    )}
                    <Input aria-label={`Counted ${s.ingredient.name}`} inputMode="decimal" placeholder="Counted" className="h-10 w-24 shrink-0 text-right tabular-nums" value={typed[id] ?? ""} onChange={(e) => setCount(id, e.target.value)} />
                  </li>
                );
              })}
            </ul>
          )}

          {counted.length > 0 && (
            <div className={cn("space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3", rise)}>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                <span><strong>{counted.length}</strong> of {stock.length} counted</span>
                <span className="text-destructive">Missing: <strong>{money(missing)}</strong></span>
                <span className="text-info">Extra: <strong>{money(extra)}</strong></span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input aria-label="Note" placeholder="Note (optional)" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} className="flex-1" />
                <Button className="transition-transform duration-150 motion-safe:active:scale-95" onClick={() => setConfirming(true)}>Save count</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className={cn("shadow-sm", rise)}>
        <CardHeader className="px-4 py-3"><CardTitle className="text-base">Past counts</CardTitle></CardHeader>
        <CardContent className="p-4 pt-0">
          {loadingHistory ? <Skeleton className="h-16 rounded-xl" /> : history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No counts yet.</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {history.map((h) => {
                const open = openId === h.id, off = h.items.filter((i) => i.variance !== 0);
                return (
                  <li key={h.id}>
                      <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : h.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors duration-150 hover:bg-muted/40">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{h.reference} · {h.warehouse?.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {new Date(h.completedAt).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {h.countedBy ?? "Unknown"} · {h.items.length} counted
                          </p>
                        </div>
                        <span className={cn("shrink-0 text-sm font-semibold tabular-nums", h.totalVarianceValue < 0 ? "text-destructive" : "text-success")}>
                          {h.totalVarianceValue === 0 ? "No difference" : `${h.totalVarianceValue < 0 ? "-" : "+"}${money(h.totalVarianceValue)}`}
                        </span>
                        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
                      </button>
                      {open && (
                        <div className="space-y-1 px-2 pb-3 text-xs motion-safe:animate-in motion-safe:fade-in">
                          {h.notes && <p className="text-muted-foreground">Note: {h.notes}</p>}
                          {off.length === 0 ? <p className="text-muted-foreground">Everything matched.</p> : off.map((i) => {
                            const unit = i.ingredient.unit?.symbol || i.ingredient.unit?.name || "";
                            return (
                              <p key={i.id} className="flex flex-wrap justify-between gap-x-3">
                                <span>{i.ingredient.name}: system {qty(i.systemQty)}, counted {qty(i.countedQty)} {unit}</span>
                                <span className={cn("font-semibold tabular-nums", i.variance < 0 ? "text-destructive" : "text-info")}>{i.varianceValue < 0 ? "-" : "+"}{money(i.varianceValue)}</span>
                              </p>
                            );
                          })}
                        </div>
                      )}
                    </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirming} onOpenChange={(o) => { if (!saving) setConfirming(o); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Set stock to your count?</AlertDialogTitle>
            <AlertDialogDescription>
              {counted.length} ingredient{counted.length === 1 ? "" : "s"} counted. Missing {money(missing)}, extra {money(extra)}. This changes the stock and today's Net Profit, and cannot be undone. A mistake is fixed by counting again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Go back</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(e) => { e.preventDefault(); save(); }}>{saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save count</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
