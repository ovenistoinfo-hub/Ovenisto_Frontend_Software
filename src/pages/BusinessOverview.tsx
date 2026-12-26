import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ArrowDownRight, ArrowUpRight, Gauge, Minus, Rocket, Scissors, Star, Tag, type LucideIcon } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { OutletFilterSelect } from "@/components/OutletFilterSelect";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useOrderEvents } from "@/hooks/use-order-events";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { useOutletFilter } from "@/hooks/useOutletFilter";
import { changePct, comparisonRanges, type ComparePreset, type DateRange } from "@/lib/comparePeriods";
import { cn } from "@/lib/utils";
import { reportService, type MenuGroup, type OverviewReport, type OverviewRow } from "@/services/report.service";

const PRESETS: { id: ComparePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "last-7-days", label: "Last 7 days" },
  { id: "month-so-far", label: "This month" },
  { id: "last-full-month", label: "Last month" },
];

const MENU: { group: MenuGroup; title: string; hint: string; icon: LucideIcon }[] = [
  { group: "star", title: "Sells a lot, earns a lot", hint: "Keep it as it is", icon: Star },
  { group: "workhorse", title: "Sells a lot, earns little", hint: "Check price or portion", icon: Tag },
  { group: "puzzle", title: "Sells little, earns a lot", hint: "Promote it", icon: Rocket },
  { group: "weak", title: "Sells little, earns little", hint: "Change it or drop it", icon: Scissors },
];

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";
const delay = (i: number) => ({ animationDelay: `${i * 40}ms` });
const dates = (r: DateRange) => (r.from === r.to ? format(parseISO(r.from), "d MMM") : `${format(parseISO(r.from), "d MMM")} – ${format(parseISO(r.to), "d MMM")}`);
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

function Panel({ title, note, i, className, children }: { title: string; note?: ReactNode; i: number; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} style={delay(i)} className={cn("rounded-xl border border-border/70 bg-card p-3.5 shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow-md", rise, className)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-xs text-muted-foreground">{children}</p>;

/** One headline figure against the time before. `better` says which way is good news. */
function Tile({ label, value, now, before, points, better, hint, i }: {
  label: string; value: string; now: number | null; before: number | null; points?: boolean; better: "higher" | "lower"; hint?: string; i: number;
}) {
  const diff = now === null || before === null ? null : points ? Math.round((now - before) * 10) / 10 : changePct(now, before);
  const good = diff !== null && diff !== 0 && (better === "higher") === diff > 0;
  const Icon = !diff ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div style={delay(i)} className={cn("rounded-xl border border-border/70 bg-card p-3 shadow-sm transition-all duration-200 hover:border-primary/40 hover:shadow-md motion-safe:hover:-translate-y-0.5", rise)}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-lg font-bold tabular-nums leading-tight sm:text-xl", now !== null && now < 0 ? "text-destructive" : "text-foreground")}>{value}</p>
      <p className={cn("mt-0.5 flex items-center gap-0.5 text-[11px] font-medium tabular-nums", !diff ? "text-muted-foreground" : good ? "text-success" : "text-destructive")}>
        {diff === null ? <span className="font-normal text-muted-foreground">Nothing to compare</span> : (
          <><Icon className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">{diff > 0 ? "Up" : diff < 0 ? "Down" : "No change"}</span>{diff === 0 ? "Same" : `${Math.abs(diff)}${points ? " points" : "%"}`}</>
        )}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Rows with a bar for their size: easier to compare than slices of a pie. */
function BarRows({ rows, money, grown }: { rows: OverviewRow[]; money: (n: number) => string; grown: boolean }) {
  const most = Math.max(1, ...rows.map((r) => r.sale));
  return (
    <table className="w-full text-xs">
      <thead><tr className="text-left text-muted-foreground">
        <th className="pb-1 font-medium">Name</th><th className="pb-1 text-right font-medium">Sales</th><th className="pb-1 pl-2 text-right font-medium">Share</th><th className="pb-1 pl-2 text-right font-medium">Profit</th>
      </tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-t border-border/50">
            <td className="w-1/2 py-1.5 pr-3">
              <span className="block break-words font-medium text-foreground">{r.name}</span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span className="block h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-700" style={{ width: grown ? `${(Math.max(0, r.sale) / most) * 100}%` : "0%" }} />
              </span>
            </td>
            <td className="whitespace-nowrap text-right tabular-nums">{money(r.sale)}</td>
            <td className="pl-2 text-right tabular-nums text-muted-foreground">{r.sharePct}%</td>
            <td className={cn("pl-2 text-right font-semibold tabular-nums", r.profitPct !== null && r.profitPct < 0 ? "text-destructive" : "text-foreground")}>{r.profitPct === null ? "–" : `${r.profitPct}%`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HourTip({ active, payload, money }: { active?: boolean; payload?: { payload: { hour: number; orders: number; sale: number } }[]; money: (n: number) => string }) {
  const p = active ? payload?.[0]?.payload : undefined;
  if (!p) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-foreground">{money(p.sale)}</p>
      <p className="text-muted-foreground">{hourLabel(p.hour)}, {p.orders} {p.orders === 1 ? "order" : "orders"}</p>
    </div>
  );
}

function Hours({ rows, money }: { rows: OverviewReport["hours"]; money: (n: number) => string }) {
  // The three best hours stand out; the rest stay quiet.
  const peak = new Set([...rows].sort((a, b) => b.sale - a.sale).slice(0, 3).filter((r) => r.sale > 0).map((r) => r.hour));
  return (
    <>
      <div className="h-44" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
            <XAxis dataKey="hour" tickFormatter={hourLabel} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={{ stroke: "hsl(var(--border))" }} tickLine={false} minTickGap={12} />
            <YAxis width={38} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} tickCount={4} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))} />
            <Tooltip content={<HourTip money={money} />} cursor={{ fill: "hsl(var(--muted) / 0.4)" }} />
            <Bar dataKey="sale" radius={[4, 4, 0, 0]} maxBarSize={36}>
              {rows.map((r) => <Cell key={r.hour} fill={peak.has(r.hour) ? "hsl(var(--primary))" : "hsl(var(--primary) / 0.4)"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only"><caption>Sales by hour</caption><tbody>{rows.map((r) => <tr key={r.hour}><th>{hourLabel(r.hour)}</th><td>{money(r.sale)}</td><td>{r.orders} orders</td></tr>)}</tbody></table>
    </>
  );
}

/** Where 100 rupees of sales go. The lines add up to 100. */
function CostSplit({ n, grown }: { n: OverviewReport["now"]; grown: boolean }) {
  const rows = [
    { name: "Food", v: n.cogs }, { name: "Salaries", v: n.salaries }, { name: "Expenses", v: n.expenses },
    { name: "Waste and shortages", v: n.foodLoss + n.stockMissing + n.cashShort }, { name: n.netProfit < 0 ? "Loss" : "Profit left", v: n.netProfit, result: true },
  ].map((r) => ({ ...r, pct: share(r.v, n.revenue) ?? 0 }));
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.pct)));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.name} className="text-xs">
          <span className="flex justify-between gap-2"><span className={r.result ? "font-semibold text-foreground" : "text-muted-foreground"}>{r.name}</span><span className="font-semibold tabular-nums text-foreground">{r.pct < 0 ? "−" : ""}{Math.abs(Math.round(r.pct * 10) / 10)}</span></span>
          <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className={cn("block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700", !r.result ? "bg-primary/60" : n.netProfit < 0 ? "bg-destructive" : "bg-success")} style={{ width: grown ? `${(Math.abs(r.pct) / most) * 100}%` : "0%" }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The whole business on one screen. Every figure is without GST and comes from the same sums as the Net Profit section. */
export default function BusinessOverview() {
  const { settings } = useData();
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { outletId, setOutletId, outlets, isSuperAdmin } = useOutletFilter();
  const [preset, setPreset] = useState<ComparePreset>("month-so-far");
  const { current, previous } = comparisonRanges(preset, new Date());

  const { data, isError, refetch } = useQuery({
    queryKey: ["business-overview", outletId, current.from, current.to, previous.from, previous.to],
    queryFn: () => reportService.getOverview(current, previous),
  });
  const refresh = useCallback(() => { queryClient.invalidateQueries({ queryKey: ["business-overview"] }); }, [queryClient]);
  useOrderEvents(refresh);
  useVisiblePolling(refresh, 180_000);

  // The bars grow from zero once the figures are in.
  const ready = !!data;
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    if (!ready) { setGrown(false); return; }
    const t = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(t);
  }, [ready]);

  const money = (n: number) => `${n < 0 ? "−" : ""}${settings.currency || "Rs."} ${Math.abs(Math.round(n)).toLocaleString()}`;
  const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 10) / 10}%`);
  const n = data?.now, b = data?.before;
  const of = (key: "cogs" | "salaries" | "expenses") => ({ now: n ? share(n[key], n.revenue) : null, before: b ? share(b[key], b.revenue) : null });
  const average = (x: OverviewReport["now"]) => (x.orders ? x.revenue / x.orders : null);

  return (
    <div className="space-y-3">
      <PageHeader
        icon={<Gauge className="h-5 w-5" />}
        title="Business overview"
        subtitle="Sales, costs, menu and stock on one page"
        actions={<OutletFilterSelect outletId={outletId} setOutletId={setOutletId} outlets={outlets} isSuperAdmin={isSuperAdmin} />}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex w-full rounded-lg border border-border/60 bg-muted/60 p-0.5 shadow-sm sm:w-auto" role="group" aria-label="Time">
          {PRESETS.map((p) => (
            <button
              key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}
              className={cn("grow whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-all motion-safe:active:scale-95 sm:px-3", preset === p.id ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >{p.label}</button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{dates(current)}</span> against {dates(previous)}. Without GST.{preset === "today" && " Today is still running."}</p>
      </div>

      {isError && !data ? (
        <div className="space-y-3 rounded-xl border border-border/70 bg-card py-12 text-center">
          <p className="text-sm text-muted-foreground">Couldn't load the overview.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </div>
      ) : !data || !n || !b ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
          <div className="grid gap-3 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-xl" />)}</div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Tile i={0} label="Net sales" value={money(n.revenue)} now={n.revenue} before={b.revenue} better="higher" />
            <Tile i={1} label="Gross profit" value={money(n.grossProfit)} now={n.grossProfit} before={b.grossProfit} better="higher" hint={`${n.grossMarginPct}% of sales`} />
            <Tile i={2} label="Net profit" value={money(n.netProfit)} now={n.netProfit} before={b.netProfit} better="higher" hint={`${n.netMarginPct}% of sales`} />
            <Tile i={3} label="Orders" value={n.orders.toLocaleString()} now={n.orders} before={b.orders} better="higher" />
            <Tile i={4} label="Food cost" value={pct(of("cogs").now)} {...of("cogs")} points better="lower" hint={money(n.cogs)} />
            <Tile i={5} label="Labour cost" value={pct(of("salaries").now)} {...of("salaries")} points better="lower" hint={n.salaries > 0 ? money(n.salaries) : "No salary paid in these days"} />
            <Tile i={6} label="Expenses" value={pct(of("expenses").now)} {...of("expenses")} points better="lower" hint={money(n.expenses)} />
            <Tile i={7} label="Average order" value={average(n) === null ? "–" : money(average(n)!)} now={average(n)} before={average(b)} better="higher" />
          </div>

          {data.noRecipe.length > 0 && (
            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">
              No recipe for {data.noRecipe.slice(0, 4).join(", ")}{data.noRecipe.length > 4 ? ` and ${data.noRecipe.length - 4} more` : ""}. Their food cost counts as 0, so profit looks too high.
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-3">
            <Panel i={3} title="Sales by hour" note={data.hours.length > 0 ? "Stronger colour: the three busiest hours" : undefined} className="lg:col-span-2">
              {data.hours.length === 0 ? <Empty>No completed sales in these days.</Empty> : <Hours rows={data.hours} money={money} />}
            </Panel>
            <Panel i={4} title="Where Rs. 100 of sales goes">
              {n.revenue <= 0 ? <Empty>No completed sales in these days.</Empty> : <CostSplit n={n} grown={grown} />}
            </Panel>

            <Panel i={5} title="Order types">{data.channels.length === 0 ? <Empty>No completed sales in these days.</Empty> : <BarRows rows={data.channels} money={money} grown={grown} />}</Panel>
            <Panel i={6} title="Categories">{data.categories.length === 0 ? <Empty>No completed sales in these days.</Empty> : <BarRows rows={data.categories} money={money} grown={grown} />}</Panel>
            <Panel i={7} title="Top items">{data.items.length === 0 ? <Empty>No completed sales in these days.</Empty> : <BarRows rows={data.items} money={money} grown={grown} />}</Panel>

            <Panel i={8} title="Menu check" note="Profit is for one plate, after food cost" className="lg:col-span-2">
              {data.menu.length < 4 ? <Empty>Needs at least 4 sold dishes with a recipe.</Empty> : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {MENU.map((m) => {
                    const dishes = data.menu.filter((d) => d.group === m.group);
                    return (
                      <div key={m.group} className="rounded-lg border border-border/60 bg-background/60 p-2.5">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><m.icon className="h-3.5 w-3.5 text-primary" aria-hidden />{m.title}</p>
                        <p className="mb-1.5 text-[11px] text-muted-foreground">{m.hint}</p>
                        {dishes.length === 0 ? <p className="text-xs text-muted-foreground">None</p> : (
                          <ul className="space-y-0.5 text-xs">
                            {dishes.slice(0, 5).map((d) => <li key={d.name} className="flex justify-between gap-2"><span className="min-w-0 break-words text-foreground">{d.name}</span><span className="shrink-0 tabular-nums text-muted-foreground">{d.qty} sold, {money(d.plateProfit)}</span></li>)}
                            {dishes.length > 5 && <li className="text-muted-foreground">and {dishes.length - 5} more</li>}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
            <Panel i={9} title="Stock and waste" note={hasPermission("warehouses") ? <Link to="/warehouses" className="font-medium text-primary hover:underline">Open stock</Link> : undefined}>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div><dt className="text-muted-foreground">Value now</dt><dd className="font-bold tabular-nums text-foreground">{money(data.stock.value)}</dd></div>
                <div><dt className="text-muted-foreground">Running low</dt><dd className={cn("font-bold tabular-nums", data.stock.low > 0 ? "text-warning" : "text-foreground")}>{data.stock.low}</dd></div>
                <div><dt className="text-muted-foreground">Finished</dt><dd className={cn("font-bold tabular-nums", data.stock.out > 0 ? "text-destructive" : "text-foreground")}>{data.stock.out}</dd></div>
              </dl>
              <p className="mt-3 border-t border-border/50 pt-2 text-xs font-medium text-foreground">Wasted in these days: {money(n.foodLoss)}</p>
              {data.waste.length > 0 && <ul className="mt-1 space-y-0.5 text-xs">{data.waste.map((w) => <li key={w.name} className="flex justify-between gap-2 text-muted-foreground"><span className="min-w-0 break-words">{w.name}</span><span className="shrink-0 tabular-nums">{money(w.value)}</span></li>)}</ul>}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
