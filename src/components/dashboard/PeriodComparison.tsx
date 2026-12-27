import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ArrowDownRight, ArrowUpRight, GitCompareArrows, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { changePct, comparisonRanges, type ComparePreset, type DateRange } from "@/lib/comparePeriods";
import { cn } from "@/lib/utils";
import { reportService } from "@/services/report.service";

const PRESETS: { id: ComparePreset; label: string }[] = [
  { id: "month-so-far", label: "This month so far" },
  { id: "last-full-month", label: "Last full month" },
];

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";
const delay = (i: number) => ({ animationDelay: `${i * 70}ms` });
const rangeLabel = (r: DateRange) => `${format(parseISO(r.from), "d MMM")} – ${format(parseISO(r.to), "d MMM")}`;

/** Whether a higher figure is good news. Food cost follows sales, so it is neither. */
type Better = "higher" | "lower" | null;

function Change({ now, before, better }: { now: number; before: number; better: Better }) {
  const pct = changePct(now, before);
  const up = now > before;
  const same = now === before;
  const good = better !== null && !same && (better === "higher") === up;
  const Icon = same ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn(
      "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap",
      better === null || same ? "bg-muted text-muted-foreground" : good ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
    )}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only">{same ? "No change" : up ? "Up" : "Down"}</span>
      {same ? "Same" : pct === null ? "New" : `${Math.abs(pct)}%`}
    </span>
  );
}

function Bar({ label, value, max, strong, grown }: { label: string; value: number; max: number; strong?: boolean; grown: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="w-12 shrink-0">{label}</span>
      <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
        <div
          className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700", strong ? "bg-primary" : "bg-muted-foreground")}
          style={{ width: grown && max > 0 ? `${(Math.max(value, 0) / max) * 100}%` : "0%" }}
        />
      </div>
    </div>
  );
}

/** Dashboard section: this month against last month, from the same figures as the Net Profit section. */
export function PeriodComparison({ outletId, currency }: { outletId: string; currency: string }) {
  const [preset, setPreset] = useState<ComparePreset>("month-so-far");
  const [grown, setGrown] = useState(false);
  const { current, previous } = comparisonRanges(preset, new Date());

  // The "net-profit" prefix lets the Dashboard's own refresh reach this query too.
  const { data, isError, refetch } = useQuery({
    queryKey: ["net-profit", "compare", outletId, current.from, current.to],
    queryFn: async () => {
      const [now, before] = await Promise.all([
        reportService.getNetProfit({ outletId, ...current }),
        reportService.getNetProfit({ outletId, ...previous }),
      ]);
      return { now, before };
    },
  });

  // The bars grow from zero once the figures are in.
  useEffect(() => {
    setGrown(false);
    if (!data) return;
    const t = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(t);
  }, [data]);

  const money = (n: number) => `${n < 0 ? "−" : ""}${currency} ${Math.abs(Math.round(n)).toLocaleString()}`;
  const count = (n: number) => n.toLocaleString();

  const now = data?.now;
  const before = data?.before;
  const cards = now && before ? [
    { label: "Sales without GST", now: now.revenue, before: before.revenue, better: "higher" as Better },
    { label: "Net profit", now: now.netProfit, before: before.netProfit, better: "higher" as Better },
    { label: "Expenses", now: now.expenses, before: before.expenses, better: "lower" as Better },
    { label: "Food loss", now: now.foodLoss, before: before.foodLoss, better: "lower" as Better },
  ] : [];
  const rows = now && before ? [
    { label: "Completed orders", now: now.orders, before: before.orders, better: "higher" as Better, show: count },
    { label: "Average order", now: now.orders ? now.revenue / now.orders : 0, before: before.orders ? before.revenue / before.orders : 0, better: "higher" as Better, show: money },
    { label: "Food cost", now: now.cogs, before: before.cogs, better: null as Better, show: money },
    { label: "Gross profit", now: now.grossProfit, before: before.grossProfit, better: "higher" as Better, show: money },
    { label: "Salaries paid", now: now.salaries, before: before.salaries, better: "lower" as Better, show: money },
    { label: "Customer claims", now: now.claims, before: before.claims, better: "lower" as Better, show: money },
    { label: "Missing stock and short cash", now: now.stockMissing + now.cashShort, before: before.stockMissing + before.cashShort, better: "lower" as Better, show: money },
  ] : [];

  return (
    <section aria-label="Compare with last month" className="rounded-2xl border border-border/80 bg-card/40 shadow-sm overflow-hidden">
      <div className="p-4 sm:p-5 space-y-4 bg-card/70 border-b border-border/50">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20 shrink-0 shadow-sm">
            <GitCompareArrows className="h-4 w-4" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">Compare with Last Month</h2>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap pt-3 border-t border-border/40">
          <div className="flex w-full items-center p-0.5 rounded-lg bg-muted/60 border border-border/60 shadow-sm sm:inline-flex sm:w-auto [&>button]:justify-center max-sm:[&>button]:grow max-sm:[&>button]:whitespace-nowrap max-sm:[&>button]:px-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => setPreset(p.id)}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium rounded-md transition-all motion-safe:active:scale-95",
                  preset === p.id ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{rangeLabel(current)}</span> against {rangeLabel(previous)}
          </span>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {isError && !data ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Couldn't load the comparison.</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : !data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
            </div>
            <Skeleton className="h-48 rounded-xl" />
          </div>
        ) : (
          <div key={preset} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {cards.map((c, i) => {
                const max = Math.max(c.now, c.before);
                return (
                  <div
                    key={c.label}
                    style={delay(i)}
                    className={cn("rounded-xl border border-border/60 bg-card p-4 shadow-xs transition-all duration-200 motion-safe:hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md", rise)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{c.label}</p>
                      <Change now={c.now} before={c.before} better={c.better} />
                    </div>
                    <p className={cn("mt-1 text-2xl font-semibold tabular-nums", c.now < 0 ? "text-destructive" : "text-foreground")}>{money(c.now)}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">was {money(c.before)}</p>
                    <div className="mt-3 space-y-1.5" aria-hidden>
                      <Bar label="Now" value={c.now} max={max} strong grown={grown} />
                      <Bar label="Before" value={c.before} max={max} grown={grown} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={cn("rounded-xl border border-border/60 bg-card overflow-x-auto", rise)} style={delay(4)}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Figure</TableHead>
                    <TableHead className="text-right">Now</TableHead>
                    <TableHead className="hidden sm:table-cell text-right">Before</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.label}>
                      <TableCell className="font-medium">{r.label}</TableCell>
                      <TableCell className="text-right tabular-nums font-semibold whitespace-nowrap">
                        {r.show(r.now)}
                        <span className="block sm:hidden text-xs font-normal text-muted-foreground">was {r.show(r.before)}</span>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-right tabular-nums text-muted-foreground whitespace-nowrap">{r.show(r.before)}</TableCell>
                      <TableCell className="text-right"><Change now={Math.round(r.now)} before={Math.round(r.before)} better={r.better} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {preset === "month-so-far" && (
              <p className="text-xs text-muted-foreground">Today is still running, so its sales count only up to now.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
