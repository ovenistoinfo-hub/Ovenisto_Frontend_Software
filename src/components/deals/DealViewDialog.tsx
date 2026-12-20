import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import type { DealRecord } from "@/services/deal.service";
import { menuService } from "@/services/menu.service";
import { reportService } from "@/services/report.service";
import { pktDateStr } from "@/lib/deals";
import { groupLabel } from "@/lib/dealLimits";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const date = (v: string) => v.slice(0, 10).split("-").reverse().join("/");

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-1 py-2 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3">
    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words text-sm">{children}</dd>
  </div>
);

interface Props {
  deal: DealRecord;
  typeLabel: string;
  statusLabel: string;
  channels: string;
  branches: string;
  onClose: () => void;
  onEdit: () => void;
}

/** Read-only look at a deal and how it has sold, without opening the edit form. */
export function DealViewDialog({ deal, typeLabel, statusLabel, channels, branches, onClose, onEdit }: Props) {
  const { hasPermission } = useAuth();
  const currency = useData().settings.currency || "Rs.";
  const money = (n: number) => `${currency} ${Math.round(n).toLocaleString()}`;
  const canReport = hasPermission("reports");

  const { data: items = [] } = useQuery({ queryKey: ["deal-view-items"], queryFn: () => menuService.getMenuItems({ limit: 500 }) });
  const { data: categories = [] } = useQuery({ queryKey: ["deal-view-categories"], queryFn: () => menuService.getCategories() });
  const { data: report, isLoading, isError } = useQuery({
    queryKey: ["deals-performance", "all-time"],
    queryFn: () => reportService.getDealsPerformance({ from: "2020-01-01", to: pktDateStr() }),
    enabled: canReport,
  });
  const perf = report?.rows.find((r) => r.dealId === deal.id);
  const { data: insights } = useQuery({
    queryKey: ["deal-insights", deal.id],
    queryFn: () => reportService.getDealInsights({ dealId: deal.id, from: "2020-01-01", to: pktDateStr() }),
    enabled: canReport,
  });
  const facts = insights?.dealOrders
    ? [
        ["Share of all orders", `${insights.sharePct}% (${insights.dealOrders} of ${insights.totalOrders})`],
        ["Average order with this deal", money(insights.dealAverage ?? 0)],
        ["Average order without it", insights.otherAverage != null ? money(insights.otherAverage) : "No other orders"],
        ["Bigger order by", insights.upliftPct != null ? `${insights.upliftPct}%` : "Not known"],
        ["Customers", `${insights.newCustomers} new, ${insights.returning} returning${insights.walkIns ? `, ${insights.walkIns} walk-in` : ""}`],
      ]
    : [];

  const dish = (itemId: string | null, variantId?: string | null) => {
    const item = items.find((i) => i.id === itemId);
    if (!item) return "Removed or unknown dish";
    const size = item.variants.find((v) => v.id === variantId)?.name;
    return size ? `${item.name} (${size})` : item.name;
  };
  const list = (lines: string[]) => (
    <ul className="space-y-0.5">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
  );

  const off = deal.flatDiscount != null ? money(deal.flatDiscount) : `${deal.discountPercent ?? 0}%`;
  const bogo = (side: "BUY" | "GET") => {
    const groups = deal.optionGroups.filter((g) => g.bogoSide === side);
    if (groups.length) return list(groups.map((g) => `${g.label}: pick ${g.maxSelections} of ${g.options.map((o) => dish(o.menuItemId, o.variantId)).join(", ")}`));
    const fixed = deal.bogoItems.filter((b) => b.role === side);
    if (fixed.length) return list(fixed.map((b) => `${b.qty} x ${dish(b.menuItemId, b.variantId)}`));
    const flat = side === "BUY" ? [deal.buyQty, deal.buyItemId, deal.buyVariantId] as const : [deal.getQty, deal.getItemId, deal.getVariantId] as const;
    return flat[1] ? `${flat[0] ?? 1} x ${dish(flat[1], flat[2])}` : "Not set";
  };

  const channelPrices = ([["Dine In", deal.dineInPrice], ["Takeaway", deal.takeAwayPrice], ["Delivery", deal.deliveryPrice], ["Foodpanda", deal.foodpandaPrice]] as const)
    .filter(([, v]) => v != null);
  const channelPercents = ([["Dine In", deal.dineInPercent], ["Takeaway", deal.takeAwayPercent], ["Delivery", deal.deliveryPercent], ["Foodpanda", deal.foodpandaPercent]] as const)
    .filter(([, v]) => v != null);

  const stats = perf
    ? [
        ["Used", `${perf.redemptions} times`],
        ["Sales", money(perf.revenue)],
        ["Discount given", money(perf.discount)],
        ...(perf.profit != null ? [["Profit", money(perf.profit)]] : []),
      ]
    : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pr-6">{deal.name}</DialogTitle>
          <DialogDescription>{deal.description || typeLabel}</DialogDescription>
        </DialogHeader>

        {deal.image && <img src={deal.image} alt="" className="max-h-52 w-full rounded-xl object-cover" />}

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{typeLabel}</Badge>
          <Badge variant="outline">{statusLabel}</Badge>
          {deal.code && <span className="rounded border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold">{deal.code}</span>}
        </div>

        {canReport && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Performance, all time</h3>
            {stats.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {stats.map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border/70 p-3">
                    <p className="text-[11px] uppercase text-muted-foreground">{label}</p>
                    <p className="text-lg font-semibold tabular-nums">{value}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {isLoading ? "Loading..." : isError ? "Couldn't load the sales figures." : "No completed order has used this deal yet."}
              </p>
            )}
          </section>
        )}

        {facts.length > 0 && (
          <dl className="rounded-xl border border-border/70 bg-muted/20 px-3 py-1">
            {facts.map(([label, value]) => <Row key={label} label={label}>{value}</Row>)}
          </dl>
        )}

        <dl className="divide-y divide-border/60">
          {deal.price != null && <Row label="Deal price">{money(deal.price)}</Row>}
          {(deal.type === "promo_code" || deal.type === "min_spend") && (
            <>
              <Row label="Discount">{off} off the order</Row>
              <Row label="How it applies">{deal.type === "promo_code" ? `Customer enters the code ${deal.code ?? ""}` : "Applied automatically"}</Row>
            </>
          )}
          {deal.type === "percentage" && (
            <>
              <Row label="Discount">{deal.flatDiscount != null ? `${money(deal.flatDiscount)} off each item` : `${deal.discountPercent ?? 0}% off`}</Row>
              <Row label="Applies on">
                {list([
                  ...deal.applicableCategories.map((id) => `All of ${categories.find((c) => c.id === id)?.name ?? "a removed category"}`),
                  ...deal.applicableItems.map((id) => dish(id)),
                ])}
              </Row>
            </>
          )}
          {deal.type === "combo" && <Row label="Includes">{list(deal.components.map((c) => `${c.qty} x ${dish(c.menuItemId, c.variantId)}`))}</Row>}
          {deal.type === "option_combo" &&
            deal.optionGroups.map((g) => (
              <Row key={g.id} label={g.label}>
                <p className="text-xs text-muted-foreground">Pick {g.maxSelections}</p>
                {list(g.options.map((o) => dish(o.menuItemId, o.variantId) + (o.extraPrice ? ` (+${money(o.extraPrice)})` : "")))}
              </Row>
            ))}
          {deal.type === "buy_x_get_y" && (
            <>
              <Row label="Buy">{bogo("BUY")}</Row>
              <Row label="Get">{bogo("GET")}</Row>
            </>
          )}
          {channelPrices.length > 0 && <Row label="Channel prices">{channelPrices.map(([c, v]) => `${c}: ${money(v as number)}`).join(", ")}</Row>}
          {channelPercents.length > 0 && <Row label="Channel discounts">{channelPercents.map(([c, v]) => `${c}: ${v}%`).join(", ")}</Row>}
          <Row label="Order types">{channels}</Row>
          <Row label="Minimum order">{deal.minSpend ? money(deal.minSpend) : "No minimum"}</Row>
          {deal.maxDiscount != null && <Row label="Most it takes off">{money(deal.maxDiscount)}</Row>}
          <Row label="Total uses">{deal.maxUses ?? "Unlimited"}</Row>
          <Row label="Per customer">{deal.maxUsesPerCustomer ? `${deal.maxUsesPerCustomer} ${deal.usePeriod ? `per ${deal.usePeriod}` : "ever"}` : "Unlimited"}</Row>
          <Row label="Customer groups">{deal.customerGroups?.length ? deal.customerGroups.map(groupLabel).join(", ") : "Everyone"}</Row>
          <Row label="Website">{deal.availableWebsite === false ? "Not offered" : "Offered"}</Row>
          {(deal.excludedCategories?.length > 0 || deal.excludedItems?.length > 0) && (
            <Row label="Not applicable on">
              {[...deal.excludedCategories.map((id) => categories.find((c) => c.id === id)?.name ?? "Removed category"), ...deal.excludedItems.map((id) => dish(id))].join(", ")}
            </Row>
          )}
          {deal.type === "min_spend" && <Row label="Priority">{deal.priority}</Row>}
          <Row label="Dates">{date(deal.validFrom)} to {deal.validTo ? date(deal.validTo) : "no end date"}</Row>
          <Row label="Days">{deal.activeDays?.length ? deal.activeDays.map((d) => DAYS[d]).join(", ") : "Every day"}</Row>
          <Row label="Time">{deal.startTime && deal.endTime ? `${deal.startTime} to ${deal.endTime}` : "All day"}</Row>
          <Row label="Branches">{branches}</Row>
          <Row label="Loyalty tiers">{deal.tiers?.length ? `${deal.tiers.join(", ")} members` : "Everyone"}</Row>
        </dl>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={onEdit}><Pencil className="mr-1.5 h-4 w-4" />Edit deal</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
