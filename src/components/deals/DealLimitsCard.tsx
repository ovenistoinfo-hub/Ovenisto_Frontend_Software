import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Globe, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DealChip } from "@/components/deals/DealChip";
import { DealTierPicker } from "@/components/deals/DealTierPicker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { menuService } from "@/services/menu.service";
import type { DealTypeValue } from "@/services/deal.service";
import { CUSTOMER_GROUPS, type DealLimits } from "@/lib/dealLimits";

interface Props {
  sectionNumber: number;
  type: DealTypeValue;
  value: DealLimits;
  onChange: (patch: Partial<DealLimits>) => void;
  /** The order-level types keep their minimum beside the code, so it is only asked here for the others. */
  minOrder: string;
  onMinOrder: (v: string) => void;
  channels: { label: string; icon: LucideIcon; on: boolean; set: (on: boolean) => void }[];
  tiers: string[];
  onTiers: (tiers: string[]) => void;
  canLoadBranchTiers: boolean;
  /** The branch picker. */
  branches: React.ReactNode;
}

const Group = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <div className="space-y-1.5">
    <p className="text-xs font-semibold text-foreground">{title}</p>
    {children}
    {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
  </div>
);

/** Where a deal is offered, who may use it and how often. Every box is optional: empty means no limit. */
export function DealLimitsCard({ sectionNumber, type, value, onChange, minOrder, onMinOrder, channels, tiers, onTiers, canLoadBranchTiers, branches }: Props) {
  const wholeOrder = type === "promo_code" || type === "min_spend";
  const discounts = wholeOrder || type === "percentage";
  const [search, setSearch] = useState("");
  const { data: categories = [] } = useQuery({ queryKey: ["deal-limit-categories"], queryFn: () => menuService.getCategories("active"), enabled: wholeOrder });
  const { data: items = [] } = useQuery({ queryKey: ["deal-limit-items"], queryFn: () => menuService.getMenuItems({ limit: 500 }), enabled: wholeOrder });
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const q = search.trim().toLowerCase();

  const digits = (v: string) => v.replace(/\D/g, "");
  const money = (v: string) => v.replace(/[^\d.]/g, "").replace(/^(\d*\.\d{0,2}).*$/, "$1");
  const number = (id: string, label: string, v: string, set: (v: string) => void, clean: (v: string) => string, placeholder: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-semibold text-foreground">{label}</Label>
      <Input id={id} inputMode={clean === money ? "decimal" : "numeric"} value={v} placeholder={placeholder} onChange={(e) => set(clean(e.target.value))} className="h-9 text-sm" />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <Card className="shadow-xs border-border/80 overflow-hidden motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300">
      <CardHeader className="border-b bg-muted/20 px-4 py-2.5">
        <CardTitle className="text-sm font-semibold text-foreground">{sectionNumber}. Restrictions, eligibility & channels</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Group title="Channels">
              <div className="flex flex-wrap gap-2">
                {channels.map((c) => <DealChip key={c.label} icon={c.icon} on={c.on} onClick={() => c.set(!c.on)}>{c.label}</DealChip>)}
                <DealChip icon={Globe} on={value.availableWebsite} onClick={() => onChange({ availableWebsite: !value.availableWebsite })}>Website</DealChip>
              </div>
            </Group>
            <Group title="Branches">{branches}</Group>
          </div>

          <div className="space-y-4">
            <Group title="Customer groups" hint="None picked = everyone. The customer needs to be in one of them.">
              <div className="flex flex-wrap gap-2">
                {CUSTOMER_GROUPS.map(([key, label]) => (
                  <DealChip key={key} on={value.customerGroups.includes(key)} onClick={() => onChange({ customerGroups: toggle(value.customerGroups, key) })}>{label}</DealChip>
                ))}
              </div>
            </Group>
            <Group title="Loyalty tiers" hint={tiers.length > 0 && value.customerGroups.length > 0 ? "The customer needs a picked group and a picked tier." : "None picked = everyone."}>
              <DealTierPicker value={tiers} onChange={onTiers} canLoadBranchTiers={canLoadBranchTiers} />
            </Group>
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-3 border-t border-border/60 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {!wholeOrder && number("deal-min-order", "Minimum order (Rs.)", minOrder, onMinOrder, money, "Any order")}
          {type === "percentage" && number("deal-item-off", "Rs. off each item", value.itemOff, (itemOff) => onChange({ itemOff }), money, "Use the percentage", "Replaces the percentage.")}
          {discounts && number("deal-cap", "Most it can take off (Rs.)", value.maxDiscount, (maxDiscount) => onChange({ maxDiscount }), money, "No cap")}
          {number("deal-max-uses", "Total uses", value.maxUses, (maxUses) => onChange({ maxUses }), digits, "Unlimited")}
          <div className="space-y-1">
            <Label htmlFor="deal-max-per" className="text-xs font-semibold text-foreground">Uses per customer</Label>
            <div className="flex gap-2">
              <Input id="deal-max-per" inputMode="numeric" placeholder="Unlimited" value={value.maxUsesPerCustomer} onChange={(e) => onChange({ maxUsesPerCustomer: digits(e.target.value) })} className="h-9 min-w-0 text-sm" />
              <Select value={value.usePeriod || "ever"} onValueChange={(v) => onChange({ usePeriod: (v === "ever" ? "" : v) as DealLimits["usePeriod"] })}>
                <SelectTrigger aria-label="Per-customer window" className="h-9 w-28 shrink-0 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ever">ever</SelectItem>
                  <SelectItem value="day">per day</SelectItem>
                  <SelectItem value="month">per month</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {value.maxUsesPerCustomer && <p className="text-[11px] text-muted-foreground">The order then needs the customer's phone number.</p>}
          </div>
          {type === "min_spend" && number("deal-priority", "Priority (1 = first)", value.priority, (priority) => onChange({ priority }), digits, "5", "If two deals qualify, the lower number applies.")}
        </div>

        {wholeOrder && (
          <div className="space-y-2 border-t border-border/60 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">Not applicable on</p>
              <Input aria-label="Search dishes to exclude" placeholder="Search a dish to exclude..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full text-sm sm:w-64" />
            </div>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <DealChip key={c.id} on={value.excludedCategories.includes(c.id)} onClick={() => onChange({ excludedCategories: toggle(value.excludedCategories, c.id) })}>{c.name}</DealChip>
              ))}
              {items.filter((i) => value.excludedItems.includes(i.id) || (q && i.name.toLowerCase().includes(q))).slice(0, 20).map((i) => (
                <DealChip key={i.id} on={value.excludedItems.includes(i.id)} onClick={() => onChange({ excludedItems: toggle(value.excludedItems, i.id) })}>{i.name}</DealChip>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
