import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { menuService } from "@/services/menu.service";
import type { DealTypeValue } from "@/services/deal.service";
import { CUSTOMER_GROUPS, type DealLimits } from "@/lib/dealLimits";

const Chip = ({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={cn("min-h-9 rounded-full border px-3 text-xs font-semibold transition-all duration-150 motion-safe:active:scale-95", on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-muted/40 text-muted-foreground hover:border-primary/40 hover:bg-muted hover:text-foreground")}>
    {children}
  </button>
);

interface Props {
  type: DealTypeValue;
  value: DealLimits;
  onChange: (patch: Partial<DealLimits>) => void;
  /** The order-level types keep their minimum beside the code, so it is only asked here for the others. */
  minOrder: string;
  onMinOrder: (v: string) => void;
}

/** Usage limits and who the deal is for. Every box is optional: empty means no limit. */
export function DealLimitsCard({ type, value, onChange, minOrder, onMinOrder }: Props) {
  const wholeOrder = type === "promo_code" || type === "min_spend";
  const discounts = wholeOrder || type === "percentage";
  const [search, setSearch] = useState("");
  const { data: categories = [] } = useQuery({ queryKey: ["deal-limit-categories"], queryFn: () => menuService.getCategories("active"), enabled: wholeOrder });
  const { data: items = [] } = useQuery({ queryKey: ["deal-limit-items"], queryFn: () => menuService.getMenuItems({ limit: 500 }), enabled: wholeOrder });
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const q = search.trim().toLowerCase();

  const number = (id: string, label: string, v: string, set: (v: string) => void, hint: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-semibold text-foreground">{label}</Label>
      <Input id={id} type="number" min={0} value={v} onChange={(e) => set(e.target.value)} className="h-9 text-sm" />
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );

  return (
    <Card className="shadow-xs border-border/80 overflow-hidden">
      <CardHeader className="pb-3 border-b bg-muted/20">
        <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-muted-foreground" />
          Limits and eligibility
        </CardTitle>
      </CardHeader>
      <CardContent className="p-5 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {!wholeOrder && number("deal-min-order", "Minimum order (Rs.)", minOrder, onMinOrder, "Items total before discounts. Empty = any order.")}
          {type === "percentage" && number("deal-item-off", "Rs. off each item", value.itemOff, (itemOff) => onChange({ itemOff }), "Use instead of the percentage. Empty = use the percentage.")}
          {discounts && number("deal-cap", "Most it can take off (Rs.)", value.maxDiscount, (maxDiscount) => onChange({ maxDiscount }), "Caps the discount on one use. Empty = no cap.")}
          {number("deal-max-uses", "Total uses", value.maxUses, (maxUses) => onChange({ maxUses }), "Across all customers. Empty = unlimited.")}
          <div className="space-y-1.5">
            <Label htmlFor="deal-max-per" className="text-xs font-semibold text-foreground">Uses per customer</Label>
            <div className="flex gap-2">
              <Input id="deal-max-per" type="number" min={0} value={value.maxUsesPerCustomer} onChange={(e) => onChange({ maxUsesPerCustomer: e.target.value })} className="h-9 text-sm" />
              <Select value={value.usePeriod || "ever"} onValueChange={(v) => onChange({ usePeriod: (v === "ever" ? "" : v) as DealLimits["usePeriod"] })}>
                <SelectTrigger aria-label="Per-customer window" className="h-9 w-32 shrink-0 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ever">ever</SelectItem>
                  <SelectItem value="day">per day</SelectItem>
                  <SelectItem value="month">per month</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-[11px] text-muted-foreground">The order then needs the customer's phone number.</p>
          </div>
          {type === "min_spend" && number("deal-priority", "Priority (1 = first)", value.priority, (priority) => onChange({ priority }), "When two minimum-spend deals qualify, the lower number applies.")}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">Customer groups</p>
          <div className="flex flex-wrap gap-2">
            {CUSTOMER_GROUPS.map(([key, label]) => (
              <Chip key={key} on={value.customerGroups.includes(key)} onClick={() => onChange({ customerGroups: toggle(value.customerGroups, key) })}>{label}</Chip>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">CRM groups. None picked = everyone. A walk-in never qualifies for a group deal.</p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 p-3">
          <Label htmlFor="deal-website" className="text-xs font-semibold text-foreground">Offer on the public website</Label>
          <Switch id="deal-website" checked={value.availableWebsite} onCheckedChange={(availableWebsite) => onChange({ availableWebsite })} />
        </div>

        {wholeOrder && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground">Not applicable on</p>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <Chip key={c.id} on={value.excludedCategories.includes(c.id)} onClick={() => onChange({ excludedCategories: toggle(value.excludedCategories, c.id) })}>{c.name}</Chip>
              ))}
            </div>
            <Input aria-label="Search dishes to exclude" placeholder="Search a dish to exclude..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 text-sm" />
            <div className="flex flex-wrap gap-2">
              {items.filter((i) => value.excludedItems.includes(i.id) || (q && i.name.toLowerCase().includes(q))).slice(0, 20).map((i) => (
                <Chip key={i.id} on={value.excludedItems.includes(i.id)} onClick={() => onChange({ excludedItems: toggle(value.excludedItems, i.id) })}>{i.name}</Chip>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">The discount is worked out without these. Deals never stack with each other anyway.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
