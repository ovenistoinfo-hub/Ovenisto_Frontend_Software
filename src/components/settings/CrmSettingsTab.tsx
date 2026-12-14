import { useEffect, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Section, Field } from "@/components/settings/SettingsParts";
import { LoyaltySettingsCard } from "@/components/settings/LoyaltySettingsCard";
import { WithPreview, CrmPreview } from "@/components/settings/SettingsPreviews";
import { SegmentBadge } from "@/components/crm/SegmentBadge";
import { settingsService } from "@/services/settings.service";
import { DEFAULT_CRM_CONFIG, type CrmConfig } from "@/services/crm.service";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";

interface Draft { newDays: string; vipOrders: string; vipSpend: string; atRiskDays: string; lostDays: string }

const draftFrom = (c: CrmConfig): Draft => ({
  newDays: String(c.newDays),
  vipOrders: String(c.vipOrders),
  vipSpend: c.vipSpend === null ? "" : String(c.vipSpend),
  atRiskDays: String(c.atRiskDays),
  lostDays: String(c.lostDays),
});

/** Mirrors the backend's `readCrmConfig`: junk or missing values fall back to the defaults. */
function readConfig(raw: Record<string, unknown> | undefined): CrmConfig {
  const whole = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 3650 ? v : d);
  const r = raw ?? {};
  const cfg: CrmConfig = {
    newDays: whole(r.newDays, DEFAULT_CRM_CONFIG.newDays),
    vipOrders: whole(r.vipOrders, DEFAULT_CRM_CONFIG.vipOrders),
    vipSpend: typeof r.vipSpend === "number" && r.vipSpend > 0 ? r.vipSpend : null,
    atRiskDays: whole(r.atRiskDays, DEFAULT_CRM_CONFIG.atRiskDays),
    lostDays: whole(r.lostDays, DEFAULT_CRM_CONFIG.lostDays),
  };
  if (cfg.lostDays <= cfg.atRiskDays) { cfg.atRiskDays = DEFAULT_CRM_CONFIG.atRiskDays; cfg.lostDays = DEFAULT_CRM_CONFIG.lostDays; }
  return cfg;
}

const wholeNumber = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN);
const inRange = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3650;

export function CrmSettingsTab() {
  const { user } = useAuth();
  const { settings } = useData();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(DEFAULT_CRM_CONFIG));
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const isSuperAdmin = !user?.outletId || user?.role === "Super Admin";

  useEffect(() => {
    if (isSuperAdmin) { setLoading(false); return; }
    settingsService.getMySettings()
      .then((s) => {
        const d = draftFrom(readConfig(s.crmConfig));
        setDraft(d);
        setSaved(JSON.stringify(d));
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [isSuperAdmin]);

  const set = (key: keyof Draft, value: string) => setDraft((p) => ({ ...p, [key]: value }));
  const dirty = JSON.stringify(draft) !== saved;

  const handleSave = async () => {
    const newDays = wholeNumber(draft.newDays);
    const vipOrders = wholeNumber(draft.vipOrders);
    const atRiskDays = wholeNumber(draft.atRiskDays);
    const lostDays = wholeNumber(draft.lostDays);
    if (![newDays, vipOrders, atRiskDays, lostDays].every(inRange)) { toast.error("Every number must be a whole number from 1 to 3650", { position: "top-center" }); return; }
    if (lostDays <= atRiskDays) { toast.error("Lost days must be more than At risk days", { position: "top-center" }); return; }
    let vipSpend: number | null = null;
    if (draft.vipSpend.trim() !== "") {
      vipSpend = Number(draft.vipSpend);
      if (!Number.isFinite(vipSpend) || vipSpend <= 0) { toast.error("VIP spend must be a number above 0, or empty", { position: "top-center" }); return; }
    }

    setSaving(true);
    try {
      await settingsService.updateSettings({ crmConfig: { newDays, vipOrders, vipSpend, atRiskDays, lostDays } });
      setSaved(JSON.stringify(draft));
      queryClient.invalidateQueries({ queryKey: ["crm-overview"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer group rules saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (isSuperAdmin) return <p className="py-8 text-center text-sm text-muted-foreground">Customer group rules are set by each branch's Admin.</p>;
  if (loadFailed) return <p className="py-8 text-center text-sm text-destructive">Could not load your branch's CRM settings. Reload the page to try again.</p>;

  const currency = settings.currency || "Rs.";
  return (
    <div className="space-y-4">
      <WithPreview preview={<CrmPreview newDays={draft.newDays} vipOrders={draft.vipOrders} atRiskDays={draft.atRiskDays} lostDays={draft.lostDays} />}>
      <Section
        icon={Users}
        title="Customer groups"
        description="These rules sort every customer into a group. Change a number and the CRM and the Customers list follow at once."
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Field id="crm-new" label="New for (days)" hint="Days after the first order a customer counts as New.">
            <div className="space-y-1.5"><SegmentBadge segment="new" /><Input id="crm-new" inputMode="numeric" value={draft.newDays} onChange={(e) => set("newDays", e.target.value)} /></div>
          </Field>
          <Field id="crm-vip" label="VIP from this many orders" hint="Completed orders at this branch.">
            <div className="space-y-1.5"><SegmentBadge segment="vip" /><Input id="crm-vip" inputMode="numeric" value={draft.vipOrders} onChange={(e) => set("vipOrders", e.target.value)} /></div>
          </Field>
          <Field id="crm-risk" label="At risk after (days without an order)" hint="Must be smaller than the Lost number.">
            <div className="space-y-1.5"><SegmentBadge segment="atRisk" /><Input id="crm-risk" inputMode="numeric" value={draft.atRiskDays} onChange={(e) => set("atRiskDays", e.target.value)} /></div>
          </Field>
          <Field id="crm-lost" label="Lost after (days without an order)" hint="Must be bigger than the At risk number.">
            <div className="space-y-1.5"><SegmentBadge segment="lost" /><Input id="crm-lost" inputMode="numeric" value={draft.lostDays} onChange={(e) => set("lostDays", e.target.value)} /></div>
          </Field>
        </div>
        <Field id="crm-spend" label="Or VIP by total spent (optional)" hint="Leave empty to use orders only.">
          <div className="flex max-w-xs items-center gap-2">
            <span className="text-sm text-muted-foreground">{currency}</span>
            <Input id="crm-spend" inputMode="decimal" placeholder="e.g. 50000" value={draft.vipSpend} onChange={(e) => set("vipSpend", e.target.value)} />
          </div>
        </Field>
      </Section>

      <LoyaltySettingsCard />
      </WithPreview>

      <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/95 backdrop-blur px-4 py-3 shadow-lg">
        <p className="text-sm text-muted-foreground">{dirty ? "You have unsaved changes." : "All changes saved."}</p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!dirty || saving} onClick={() => setDraft(JSON.parse(saved))}>Discard</Button>
          <Button className="gradient-primary text-primary-foreground" disabled={!dirty || saving} onClick={handleSave}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>
  );
}
