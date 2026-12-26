import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, Tag } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { dealService, type DealRecord } from "@/services/deal.service";
import { menuService } from "@/services/menu.service";
import { outletService } from "@/services/outlet.service";
import { reportService } from "@/services/report.service";
import { pktDateStr } from "@/lib/deals";
import { groupLabel } from "@/lib/dealLimits";
import { dealEconomics } from "@/lib/dealEconomics";
import { cn } from "@/lib/utils";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TYPE_LABEL: Record<DealRecord["type"], string> = {
  combo: "Fixed Price Combo", option_combo: "Customizable", percentage: "% Discount",
  buy_x_get_y: "BOGO (Buy X Get Y)", promo_code: "Promo Code", min_spend: "Minimum Spend Deal",
};
const date = (v: string) => v.slice(0, 10).split("-").reverse().join("/");

/** Entrance for every card: a short rise and fade, staggered by position, skipped for users who prefer less motion. */
const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";
const delay = (i: number) => ({ animationDelay: `${i * 70}ms` });

function Block({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Card className={cn("shadow-xs border-border/80 overflow-hidden transition-shadow duration-200 hover:shadow-md", rise)} style={delay(n + 3)}>
      <CardHeader className="pb-3 border-b bg-muted/20">
        <CardTitle className="text-sm font-semibold uppercase tracking-wider text-foreground">{n}. {title}</CardTitle>
      </CardHeader>
      <CardContent className="p-5">{children}</CardContent>
    </Card>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0 space-y-0.5">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm font-semibold text-foreground">{children}</dd>
  </div>
);

const Line = ({ label, value, strong, bad }: { label: string; value: ReactNode; strong?: boolean; bad?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-2 last:border-0">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className={cn("text-sm tabular-nums", strong ? "font-bold" : "font-medium", bad && "text-destructive")}>{value}</span>
  </div>
);

/** A ring that fills to `pct` (0-100). */
function Ring({ pct, label }: { pct: number | null; label: string }) {
  const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct ?? 0));
  const [shown, setShown] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShown(true), 200); return () => clearTimeout(t); }, []);
  return (
    <div className="relative h-24 w-24 shrink-0" role="img" aria-label={pct == null ? `${label}: not known` : `${label} ${pct}%`}>
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
        {pct != null && <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (shown ? v : 0) / 100)} className={cn("motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-out", pct < 0 ? "stroke-destructive" : "stroke-primary")} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-bold tabular-nums">{pct == null ? "n/a" : `${pct}%`}</span>
        <span className="text-[10px] uppercase text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}

export default function DealView() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const currency = useData().settings.currency || "Rs.";
  const money = (n: number) => `${currency} ${Math.round(n).toLocaleString()}`;
  const canReport = hasPermission("reports");

  const { data: deal, isLoading, isError } = useQuery({ queryKey: ["deal", id], queryFn: () => dealService.getDeal(id), enabled: !!id });
  const { data: items = [], isLoading: itemsLoading } = useQuery({ queryKey: ["deal-view-items"], queryFn: () => menuService.getMenuItems({ limit: 500 }) });
  const { data: categories = [], isLoading: categoriesLoading } = useQuery({ queryKey: ["deal-view-categories"], queryFn: () => menuService.getCategories() });
  const { data: outlets = [] } = useQuery({ queryKey: ["outlets"], queryFn: () => outletService.getOutlets() });
  const { data: report } = useQuery({
    queryKey: ["deals-performance", "all-time"],
    queryFn: () => reportService.getDealsPerformance({ from: "2020-01-01", to: pktDateStr() }),
    enabled: canReport,
  });
  const { data: ins } = useQuery({
    queryKey: ["deal-insights", id],
    queryFn: () => reportService.getDealInsights({ dealId: id, from: "2020-01-01", to: pktDateStr() }),
    enabled: canReport && !!id,
  });

  // Names come from the menu, so wait for it: otherwise every dish flashes as "Removed or unknown".
  if (isLoading || itemsLoading || categoriesLoading) return <div className="py-24 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /></div>;
  if (isError || !deal) {
    return (
      <div className="py-24 text-center space-y-3">
        <p className="text-sm font-semibold">This deal could not be loaded.</p>
        <Button variant="outline" onClick={() => navigate("/deals")}>Back to deals</Button>
      </div>
    );
  }

  const dish = (itemId: string | null, variantId?: string | null) => {
    const it = items.find((i) => i.id === itemId);
    if (!it) return "Removed or unknown dish";
    const size = it.variants.find((v) => v.id === variantId)?.name;
    return size ? `${it.name} (${size})` : it.name;
  };
  const perf = report?.rows.find((r) => r.dealId === deal.id);
  const eco = dealEconomics(deal, items);
  const today = pktDateStr();
  const status = !deal.isActive ? "Draft" : deal.validTo && deal.validTo.slice(0, 10) < today ? "Expired" : deal.validFrom.slice(0, 10) > today ? "Scheduled" : "Active";

  const channels = [deal.availableDineIn && "Dine In", deal.availableTakeaway && "Takeaway", deal.availableDelivery && "Delivery", deal.availableWebsite === false ? null : "Website"].filter(Boolean) as string[];
  const branches = deal.outletIds.length ? deal.outletIds.map((o) => outlets.find((x) => x.id === o)?.name ?? "A branch").join(", ") : "All branches";

  // Section 2: what is in the deal, one row per part.
  const rows: { name: string; kind: string; qty: string | number }[] = [];
  const side = (s: "BUY" | "GET") => {
    const groups = deal.optionGroups.filter((g) => g.bogoSide === s);
    if (groups.length) return groups.map((g) => ({ name: `${g.label}: ${g.options.map((o) => dish(o.menuItemId, o.variantId)).join(", ")}`, qty: g.maxSelections }));
    const fixed = deal.bogoItems.filter((b) => b.role === s);
    if (fixed.length) return fixed.map((b) => ({ name: dish(b.menuItemId, b.variantId), qty: b.qty }));
    const flat = s === "BUY" ? [deal.buyItemId, deal.buyVariantId, deal.buyQty] : [deal.getItemId, deal.getVariantId, deal.getQty];
    return flat[0] ? [{ name: dish(flat[0] as string, flat[1] as string | null), qty: (flat[2] as number | null) ?? 1 }] : [];
  };
  if (deal.type === "combo") deal.components.forEach((c) => rows.push({ name: dish(c.menuItemId, c.variantId), kind: "Included item", qty: c.qty }));
  else if (deal.type === "option_combo") deal.optionGroups.forEach((g) => rows.push({ name: `${g.label}: ${g.options.map((o) => dish(o.menuItemId, o.variantId)).join(", ")}`, kind: "Choice step", qty: g.maxSelections }));
  else if (deal.type === "percentage") {
    deal.applicableCategories.forEach((c) => rows.push({ name: `Every dish in ${categories.find((x) => x.id === c)?.name ?? "a removed category"}`, kind: "Eligible", qty: 1 }));
    deal.applicableItems.forEach((i) => rows.push({ name: dish(i), kind: "Eligible", qty: 1 }));
  } else if (deal.type === "buy_x_get_y") {
    side("BUY").forEach((r) => rows.push({ ...r, kind: "Qualifying item (paid)" }));
    side("GET").forEach((r) => rows.push({ ...r, kind: "Reward item (free)" }));
  } else rows.push({ name: "Entire order (items total)", kind: "Cart total", qty: 1 });

  const off = deal.flatDiscount != null ? money(deal.flatDiscount) : `${deal.discountPercent ?? 0}%`;
  const benefit =
    deal.type === "combo" || deal.type === "option_combo" ? `${money(deal.price ?? 0)} for the deal${eco ? ` (save ${money(eco.discount)})` : ""}`
    : deal.type === "percentage" ? (deal.flatDiscount != null ? `${off} off each item` : `${off} off eligible items`)
    : deal.type === "buy_x_get_y" ? "Reward items are free when the paid items are bought"
    : `${off} off${deal.minSpend ? ` an order of ${money(deal.minSpend)} or more` : " the order"}${deal.type === "min_spend" ? ", applied automatically" : ""}`;

  const used = perf?.redemptions ?? 0;
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
  const repeatTotal = (ins?.newCustomers ?? 0) + (ins?.returning ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/deals")} className="rounded-xl hover:bg-muted/80" aria-label="Back to deals"><ArrowLeft className="h-5 w-5" /></Button>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{deal.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant="outline">{TYPE_LABEL[deal.type]}</Badge>
              <Badge variant="outline" className={cn("gap-1.5", status === "Active" && "border-success/40 text-success")}><span className={cn("h-1.5 w-1.5 rounded-full", status === "Active" ? "bg-success" : "bg-muted-foreground")} />{status}</Badge>
              {deal.code && <span className="rounded border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold">{deal.code}</span>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button variant="outline" size="sm" onClick={() => navigate("/deals")}>Back</Button>
          <Button size="sm" className="bg-primary px-5 font-semibold text-primary-foreground transition-transform hover:bg-primary/90 motion-safe:active:scale-95" onClick={() => navigate(`/deals/edit/${deal.id}`)}><Pencil className="mr-1.5 h-4 w-4" />Edit deal</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Customer gets", value: benefit, long: true },
          { label: "Times used", value: canReport ? (report ? used.toLocaleString() : "...") : "n/a", sub: deal.maxUses ? `of ${deal.maxUses.toLocaleString()} allowed` : "no limit" },
          { label: "Deal sales", value: canReport ? (ins ? money(ins.dealSales) : "...") : "n/a", sub: canReport && ins ? `${ins.sharePct}% of all orders` : undefined },
          { label: "Profit margin", value: eco?.marginPct != null ? `${eco.marginPct}%` : "n/a", sub: eco ? eco.basis : "depends on what the customer picks" },
        ].map((t, i) => (
          <Card key={t.label} className={cn("shadow-xs border-border/80 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md", rise)} style={delay(i)}>
            <CardContent className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t.label}</p>
              <p className={cn("mt-1.5 font-semibold tabular-nums text-foreground", t.long ? "text-sm leading-snug" : "text-2xl")}>{t.value}</p>
              {t.sub && <p className="mt-0.5 text-xs text-muted-foreground">{t.sub}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Block n={1} title="Basic information & targeting">
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <Fact label="Deal name">{deal.name}</Fact>
            <Fact label="Deal code">{deal.code ? <span className="font-mono">{deal.code}</span> : "No code"}</Fact>
            <div className="sm:col-span-2"><Fact label="Description">{deal.description || "No description"}</Fact></div>
            <Fact label="Applies to">{channels.join(", ") || "No order type"}</Fact>
            <Fact label="Branches">{branches}</Fact>
            <Fact label="Priority">{deal.type === "min_spend" ? `Priority ${deal.priority} (1 = highest)` : "Not used for this format"}</Fact>
            <Fact label="Deal type">{TYPE_LABEL[deal.type]}</Fact>
          </dl>
          {deal.image ? <img src={deal.image} alt="" className="h-36 w-full rounded-xl object-cover sm:h-full" /> : <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground sm:h-full"><Tag className="h-6 w-6" /></div>}
        </div>
      </Block>

      <Block n={2} title="Included items & pricing">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-12 text-xs">#</TableHead>
                <TableHead className="text-xs">Item name / description</TableHead>
                <TableHead className="text-xs">Item type</TableHead>
                <TableHead className="w-24 text-right text-xs">Qty</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground">Nothing is set up for this deal yet.</TableCell></TableRow>
              ) : rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="text-xs tabular-nums text-muted-foreground">{i + 1}</TableCell>
                  <TableCell className="break-words text-sm font-medium">{r.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.kind}</TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{r.qty}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-primary bg-primary/[0.06] p-3">
            <p className="text-[11px] font-bold uppercase text-muted-foreground">Effective deal price / benefit</p>
            <p className="mt-1 text-base font-semibold">{benefit}</p>
          </div>
          {(deal.dineInPrice != null || deal.takeAwayPrice != null || deal.deliveryPrice != null || deal.foodpandaPrice != null) && (
            <div className="rounded-xl border border-border/70 p-3">
              <p className="text-[11px] font-bold uppercase text-muted-foreground">Price per order type</p>
              <p className="mt-1 text-sm font-medium">{([["Dine In", deal.dineInPrice], ["Takeaway", deal.takeAwayPrice], ["Delivery", deal.deliveryPrice], ["Foodpanda", deal.foodpandaPrice]] as const).filter(([, v]) => v != null).map(([c, v]) => `${c}: ${money(v as number)}`).join("  ·  ")}</p>
            </div>
          )}
        </div>
      </Block>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card className="shadow-xs border-border/80 overflow-hidden">
          <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-sm font-semibold text-foreground">Profitability summary</CardTitle></CardHeader>
          <CardContent className="p-5">
            {eco ? (
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <Ring pct={eco.marginPct} label="margin" />
                <div className="min-w-0 flex-1">
                  <p className="mb-1 text-xs text-muted-foreground">Per deal: {eco.basis}, at today's menu prices</p>
                  <Line label="Regular price" value={money(eco.regular)} />
                  <Line label="Deal discount" value={`- ${money(eco.discount)}`} />
                  <Line label="Deal price" value={money(eco.dealPrice)} strong />
                  <Line label="Cost" value={eco.cost == null ? "Not known for this format" : money(eco.cost)} />
                  <Line label="Profit" value={eco.profit == null ? "n/a" : money(eco.profit)} strong bad={(eco.profit ?? 0) < 0} />
                  <Line label="Profit margin" value={eco.marginPct == null ? "n/a" : `${eco.marginPct}%`} bad={(eco.marginPct ?? 0) < 0} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{deal.type === "promo_code" || deal.type === "min_spend"
                  ? "This deal comes off any order, so there is no single example to work out. Set a minimum order to see one."
                  : "Profit can't be worked out for this deal: the customer chooses the dishes, so there is no single price to compare."}</p>
            )}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card className="shadow-xs border-border/80 overflow-hidden">
            <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-sm font-semibold text-foreground">How it has sold <span className="text-xs font-normal text-muted-foreground">without GST</span></CardTitle></CardHeader>
            <CardContent className="p-5">
              {!canReport ? <p className="text-sm text-muted-foreground">Sales figures need the Reports permission.</p> : (
                <>
                  <Line label="Total orders" value={ins ? ins.totalOrders.toLocaleString() : "..."} />
                  <Line label="Orders with this deal" value={ins ? `${ins.dealOrders.toLocaleString()} (${ins.sharePct}%)` : "..."} />
                  <Line label="Total sales" value={ins ? money(ins.totalSales) : "..."} />
                  <Line label="Deal sales" value={ins ? money(ins.dealSales) : "..."} />
                  <Line label="Discount given" value={perf ? money(perf.discount) : money(0)} />
                  <Line label="Bigger order by" value={ins?.upliftPct != null ? `${ins.upliftPct}%` : "Not known"} strong />
                </>
              )}
            </CardContent>
          </Card>
          {canReport && (
            <Card className="shadow-xs border-border/80 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-sm font-semibold text-foreground">Performance overview (per order) <span className="text-xs font-normal text-muted-foreground">without GST</span></CardTitle></CardHeader>
              <CardContent className="p-5">
                <Line label="Share of all orders" value={ins ? `${ins.sharePct}%` : "..."} />
                <Line label="Average order with this deal" value={ins?.dealAverage != null ? money(ins.dealAverage) : "No orders yet"} />
                <Line label="Average order without it" value={ins?.otherAverage != null ? money(ins.otherAverage) : "No other orders"} />
                <Line label="New customers" value={repeatTotal ? `${pct(ins!.newCustomers, repeatTotal)}%` : "n/a"} />
                <Line label="Repeat customers" value={repeatTotal ? `${pct(ins!.returning, repeatTotal)}%` : "n/a"} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Block n={3} title="Deal validity & timing rules">
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-4">
          <Fact label="Start date">{date(deal.validFrom)}</Fact>
          <Fact label="End date">{deal.validTo ? date(deal.validTo) : "Never expires"}</Fact>
          <Fact label="Active hours">{deal.startTime && deal.endTime ? `${deal.startTime} to ${deal.endTime}` : "All day"}</Fact>
          <Fact label="Active days">{deal.activeDays?.length ? deal.activeDays.map((d) => DAYS[d]).join(", ") : "Every day"}</Fact>
        </dl>
      </Block>

      <Block n={4} title="Restrictions, eligibility & channels">
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Min. order amount">{deal.minSpend ? money(deal.minSpend) : "No minimum"}</Fact>
          <Fact label="Max total uses">
            {deal.maxUses ? `${deal.maxUses.toLocaleString()} total${canReport && report ? ` (${used.toLocaleString()} used, ${Math.max(0, deal.maxUses - used).toLocaleString()} left)` : ""}` : "Unlimited"}
          </Fact>
          <Fact label="Max uses per customer">{deal.maxUsesPerCustomer ? `${deal.maxUsesPerCustomer} per customer${deal.usePeriod ? ` per ${deal.usePeriod}` : ""}` : "Unlimited"}</Fact>
          <Fact label="Customer group">{deal.customerGroups?.length ? deal.customerGroups.map(groupLabel).join(", ") : "All customers"}</Fact>
          <Fact label="Loyalty tiers">{deal.tiers?.length ? `${deal.tiers.join(", ")} members` : "Everyone"}</Fact>
          <Fact label="Active channels"><span className="text-foreground">{channels.join(", ") || "None"}</span></Fact>
          {deal.maxDiscount != null && <Fact label="Most it takes off">{money(deal.maxDiscount)}</Fact>}
          <div className="sm:col-span-2 lg:col-span-3">
            <Fact label="Not applicable on">
              {deal.excludedCategories?.length || deal.excludedItems?.length
                ? [...deal.excludedCategories.map((c) => categories.find((x) => x.id === c)?.name ?? "A removed category"), ...deal.excludedItems.map((i) => dish(i))].join(", ")
                : "Nothing is excluded. One discount per order always applies, so deals never stack."}
            </Fact>
          </div>
        </dl>
      </Block>
    </div>
  );
}
