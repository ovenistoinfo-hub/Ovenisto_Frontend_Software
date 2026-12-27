import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BreakEven } from "@/services/report.service";

const NO_ANSWER: Record<NonNullable<BreakEven["reason"]>, string> = {
  "no-sales": "No completed sales in these days yet, so there is nothing to work it out from.",
  "no-costs": "No expenses or salaries are recorded in these days. Add rent, bills and salaries to see it.",
  "sold-at-a-loss": "Food, losses, packaging and delivery cost more than the sales bring in, so selling more can't cover the rest. Check prices and recipes first.",
};

/** How much the branch must sell a day before it earns anything. Always the last 30 days, whatever dates are picked above. */
export function BreakEvenCard({ data, money }: { data: BreakEven; money: (n: number) => string }) {
  const needed = data.neededSalesPerDay;
  const reached = needed !== null && data.salesPerDay >= needed;
  const share = needed ? Math.min(100, Math.round((data.salesPerDay / needed) * 100)) : 0;

  // The bar grows from zero once the figures are in.
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3 transition-all duration-200 hover:border-primary/40 hover:shadow-md motion-safe:hover:-translate-y-0.5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Scale className="h-4 w-4 text-primary" aria-hidden />
          Break-even
        </p>
        <p className="text-xs text-muted-foreground">
          Last {data.days} days, {format(parseISO(data.from), "d MMM")} – {format(parseISO(data.to), "d MMM")}
        </p>
      </div>

      {needed === null || data.reason ? (
        <p className="text-sm text-muted-foreground">{NO_ANSWER[data.reason ?? "no-sales"]}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Needed a day</p>
              <p className="text-xl font-bold tabular-nums text-foreground">{money(needed)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">about {data.neededOrdersPerDay?.toLocaleString()} orders</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Selling a day</p>
              <p className={cn("text-xl font-bold tabular-nums", reached ? "text-success" : "text-destructive")}>{money(data.salesPerDay)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">about {data.ordersPerDay.toLocaleString()} orders</p>
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700", reached ? "bg-success" : "bg-destructive")}
              style={{ width: grown ? `${share}%` : "0%" }}
            />
          </div>
          <p className={cn("text-sm font-medium", reached ? "text-success" : "text-destructive")}>
            {reached
              ? `Past break-even by ${money(data.salesPerDay - needed)} a day`
              : `${money(needed - data.salesPerDay)} more a day needed to break even`}
          </p>
          <p className="text-xs text-muted-foreground">
            Rent, bills and salaries came to {money(data.fixedCosts)}. Out of every {money(100)} sold, {money(data.keptPct)} is left after food, losses, packaging and delivery. Sales here are without GST.
          </p>
        </>
      )}
    </div>
  );
}
