import { useEffect, useMemo, useState } from "react";
import { Award, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Section, Field, ToggleRow } from "@/components/settings/SettingsParts";
import { RewardRows, type RewardRow } from "@/components/settings/RewardRows";
import { dealService } from "@/services/deal.service";
import { loyaltyService, type LoyaltyConfig } from "@/services/loyalty.service";
import { useData } from "@/contexts/DataContext";

interface TierRow { name: string; minPoints: string; dealId: string | null }
interface Draft {
  enabled: boolean; pointsPerAmount: string; amountPerPoint: string;
  redeemRupeesPer100: string; minRedeemPoints: string; maxRedeemPercent: string; tiers: TierRow[]; rewards: RewardRow[];
}

const toDraft = (c: LoyaltyConfig): Draft => ({
  enabled: c.enabled,
  pointsPerAmount: String(c.pointsPerAmount),
  amountPerPoint: String(c.amountPerPoint),
  redeemRupeesPer100: String(c.redeemRupeesPer100),
  minRedeemPoints: String(c.minRedeemPoints),
  maxRedeemPercent: String(c.maxRedeemPercent),
  tiers: c.tiers.map((t) => ({ name: t.name, minPoints: String(t.minPoints), dealId: t.dealId ?? null })),
  rewards: (c.rewards ?? []).map((r) => ({ id: r.id, menuItemId: r.menuItemId, variantId: r.variantId, points: String(r.points) })),
});

const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN);

/** Settings -> CRM: loyalty points and tiers for the branch. Saves on its own (its own endpoint). */
export function LoyaltySettingsCard() {
  const { settings } = useData();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loyaltyService.getSettings()
      .then((c) => { const d = toDraft(c); setDraft(d); setSaved(JSON.stringify(d)); })
      .catch(() => setLoadFailed(true));
  }, []);

  const { data: deals = [] } = useQuery({ queryKey: ["deals-all"], queryFn: () => dealService.getDeals(), staleTime: 5 * 60_000 });
  const dealsByTier = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const d of deals) for (const t of d.tiers ?? []) m.set(t.toLowerCase(), [...(m.get(t.toLowerCase()) ?? []), d.name]);
    return m;
  }, [deals]);

  if (loadFailed) return <p className="py-4 text-center text-sm text-destructive">Could not load loyalty settings. Reload the page to try again.</p>;
  if (!draft) return <div className="flex h-24 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  const currency = settings.currency || "Rs.";
  const dirty = JSON.stringify(draft) !== saved;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((p) => (p ? { ...p, [k]: v } : p));
  const setTier = (i: number, patch: Partial<TierRow>) => set("tiers", draft.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  const save = async () => {
    const nums = {
      pointsPerAmount: whole(draft.pointsPerAmount), amountPerPoint: whole(draft.amountPerPoint),
      redeemRupeesPer100: whole(draft.redeemRupeesPer100), minRedeemPoints: whole(draft.minRedeemPoints),
      maxRedeemPercent: whole(draft.maxRedeemPercent),
    };
    if (Object.values(nums).some((n) => !Number.isInteger(n) || n < 1)) { toast.error("Every number must be a whole number above 0", { position: "top-center" }); return; }
    if (nums.minRedeemPoints < 100) { toast.error("Minimum to redeem is 100 points", { position: "top-center" }); return; }
    if (nums.maxRedeemPercent > 100) { toast.error("Most of a bill can be 100% at most", { position: "top-center" }); return; }
    const tiers = draft.tiers.map((t) => ({ name: t.name.trim(), minPoints: whole(t.minPoints), dealId: t.dealId }));
    if (tiers.some((t) => !t.name || !Number.isInteger(t.minPoints))) { toast.error("Every tier needs a name and a points number", { position: "top-center" }); return; }
    const rewards = draft.rewards.map((r) => ({ id: r.id, menuItemId: r.menuItemId, variantId: r.variantId, points: whole(r.points) }));
    if (rewards.some((r) => !r.menuItemId || !(r.points >= 1))) { toast.error("Every free item needs a dish and its points", { position: "top-center" }); return; }
    setSaving(true);
    try {
      const out = await loyaltyService.updateSettings({ enabled: draft.enabled, ...nums, tiers, rewards });
      const d = toDraft(out);
      setDraft(d); setSaved(JSON.stringify(d));
      queryClient.invalidateQueries({ queryKey: ["loyalty-settings"] });
      toast.success("Loyalty settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally { setSaving(false); }
  };

  return (
    <Section
      icon={Award}
      title="Loyalty points and tiers"
      description="Customers earn points on completed orders. A tier follows the points earned in the last 12 months, so spending points never lowers it."
    >
      <ToggleRow id="loy-on" label="Loyalty points" hint="Off by default. Switch on to start earning points at this branch." checked={draft.enabled} onChange={(v) => set("enabled", v)} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field id="loy-ppa" label="Points earned" hint="Points for every block of spend below.">
          <Input id="loy-ppa" inputMode="numeric" value={draft.pointsPerAmount} onChange={(e) => set("pointsPerAmount", e.target.value)} />
        </Field>
        <Field id="loy-app" label={`For every (${currency})`} hint="Delivery fee does not earn points.">
          <Input id="loy-app" inputMode="numeric" value={draft.amountPerPoint} onChange={(e) => set("amountPerPoint", e.target.value)} />
        </Field>
        <Field id="loy-red" label={`${currency} off per 100 points`} hint="What 100 points are worth at checkout.">
          <Input id="loy-red" inputMode="numeric" value={draft.redeemRupeesPer100} onChange={(e) => set("redeemRupeesPer100", e.target.value)} />
        </Field>
        <Field id="loy-min" label="Minimum points to redeem" hint="At least 100.">
          <Input id="loy-min" inputMode="numeric" value={draft.minRedeemPoints} onChange={(e) => set("minRedeemPoints", e.target.value)} />
        </Field>
        <Field id="loy-max" label="Most of a bill points can pay (%)" hint="Customer still pays the rest.">
          <Input id="loy-max" inputMode="numeric" value={draft.maxRedeemPercent} onChange={(e) => set("maxRedeemPercent", e.target.value)} />
        </Field>
      </div>

      {whole(draft.amountPerPoint) > 0 && whole(draft.pointsPerAmount) > 0 && whole(draft.redeemRupeesPer100) > 0 && (
        <p className="rounded-lg border border-dashed border-primary/30 bg-primary/5 px-3 py-2.5 text-xs">
          A {currency} 2,000 order earns <strong>{Math.floor(2000 / whole(draft.amountPerPoint)) * whole(draft.pointsPerAmount)} points</strong>. 100 points take <strong>{currency} {whole(draft.redeemRupeesPer100)}</strong> off a later bill.
        </p>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">Tiers</p>
        <div className="space-y-2">
          {draft.tiers.map((t, i) => {
            const linked = dealsByTier.get(t.name.trim().toLowerCase()) ?? [];
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 p-2">
                <Input aria-label="Tier name" className="w-36" value={t.name} onChange={(e) => setTier(i, { name: e.target.value })} />
                <span className="text-xs text-muted-foreground">from</span>
                <Input aria-label="Points from" className="w-28" inputMode="numeric" value={t.minPoints} onChange={(e) => setTier(i, { minPoints: e.target.value })} />
                <span className="text-xs text-muted-foreground">points</span>
                <span className="order-last w-full text-xs text-muted-foreground sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">
                  {linked.length ? `Deals: ${linked.join(", ")}` : "No deal yet. Pick this tier in a deal's \"Loyalty tiers\"."}
                </span>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${t.name || "tier"}`} disabled={draft.tiers.length <= 1} onClick={() => set("tiers", draft.tiers.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
        </div>
        <Button type="button" variant="outline" size="sm" disabled={draft.tiers.length >= 8} onClick={() => set("tiers", [...draft.tiers, { name: "", minPoints: "", dealId: null }])}>
          <Plus className="mr-1 h-4 w-4" /> Add tier
        </Button>
      </div>

      <RewardRows
        rows={draft.rewards}
        onChange={(rewards) => set("rewards", rewards)}
        rupeesPerPoint={whole(draft.amountPerPoint) > 0 && whole(draft.pointsPerAmount) > 0 ? whole(draft.amountPerPoint) / whole(draft.pointsPerAmount) : null}
        currency={currency}
      />

      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={!dirty || saving} onClick={() => setDraft(JSON.parse(saved))}>Discard</Button>
        <Button className="gradient-primary text-primary-foreground" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save loyalty"}</Button>
      </div>
    </Section>
  );
}
