import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Field } from "@/components/settings/SettingsParts";
import { warehouseService, type WarehouseRecord, type WarehouseType } from "@/services/warehouse.service";
import { outletService } from "@/services/outlet.service";
import { buildWarehouseTree } from "@/lib/warehouseTree";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<WarehouseType, string> = { MAIN: "Main warehouse", BRANCH: "Branch store", KITCHEN: "Kitchen" };

interface Draft {
  id: string | null;
  name: string;
  code: string;
  address: string;
  type: WarehouseType;
  outletId: string;
  managerId: string;
  isActive: boolean;
}

const blank = (type: WarehouseType, outletId: string): Draft => ({ id: null, name: "", code: "", address: "", type, outletId, managerId: "", isActive: true });
const draftOf = (w: WarehouseRecord): Draft => ({
  id: w.id, name: w.name, code: w.code, address: w.address || "", type: w.type,
  outletId: w.outletId || "", managerId: w.managerId || "", isActive: w.isActive,
});

const Stat = ({ label, value, warn }: { label: string; value: number; warn?: boolean }) => (
  <div className="px-4 py-3">
    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className={cn("text-2xl font-semibold tabular-nums", warn && "text-warning")}>{value}</p>
  </div>
);

const Connector = ({ label }: { label?: string }) => (
  <div className="flex flex-col items-center" aria-hidden="true">
    <span className="h-3 w-0.5 bg-border" />
    {label && <span className="rounded-full bg-muted px-3 py-0.5 text-xs font-semibold text-muted-foreground">{label}</span>}
    {label && <span className="h-3 w-0.5 bg-border" />}
  </div>
);

export function WarehousesTab() {
  const { user } = useAuth();
  const canEdit = ["Super Admin", "Admin"].includes(user?.role ?? "");
  const [list, setList] = useState<WarehouseRecord[]>([]);
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  // The API lists active or inactive rows, never both.
  const fetchAll = async () => (await Promise.all([warehouseService.getAll(), warehouseService.getAll({ isActive: false })])).flat();
  const refresh = async () => setList(await fetchAll());

  useEffect(() => {
    Promise.all([fetchAll(), outletService.getOutlets()])
      .then(([rows, outs]) => {
        setList(rows);
        setOutlets(outs.map((o) => ({ id: o.id, name: o.name })));
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>;
  if (loadFailed) return <p className="py-8 text-center text-sm text-destructive">Could not load warehouses. Reload the page to try again.</p>;

  const active = list.filter((w) => w.isActive);
  const hasMain = active.some((w) => w.type === "MAIN");
  // A branch user's list holds only their own branch, so don't report the others as empty.
  const visibleOutlets = user?.role === "Super Admin" ? outlets : outlets.filter((o) => o.id === user?.outletId || list.some((w) => w.outletId === o.id));
  const tree = buildWarehouseTree(showInactive ? list : active, visibleOutlets);
  const noKitchen = visibleOutlets.filter((o) => !active.some((w) => w.type === "KITCHEN" && w.outletId === o.id)).length;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((p) => (p ? { ...p, [key]: value } : p));

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error("Name is required");
    if (!draft.address.trim()) return toast.error("Address is required");
    if (draft.type !== "MAIN" && !draft.outletId) return toast.error("Choose the outlet");
    const data = {
      name: draft.name, code: draft.code || undefined, address: draft.address,
      outletId: draft.type === "MAIN" ? undefined : draft.outletId, managerId: draft.managerId || undefined,
    };
    setSaving(true);
    try {
      if (draft.id) await warehouseService.update(draft.id, { ...data, isActive: draft.isActive });
      else await warehouseService.create({ ...data, type: draft.type });
      toast.success(draft.id ? "Updated" : "Warehouse added");
      setDraft(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await warehouseService.delete(id);
      toast.success("Deleted");
      setDraft(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete");
    }
  };

  const node = (w: WarehouseRecord) => (
    <button
      key={w.id}
      type="button"
      aria-pressed={draft?.id === w.id}
      onClick={() => setDraft(draftOf(w))}
      className={cn(
        "w-full max-w-xs rounded-lg border-2 bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/50",
        draft?.id === w.id ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-words text-sm font-medium">{w.name}</span>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", w.isActive ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>
          {w.isActive ? "Active" : "Inactive"}
        </span>
      </span>
      <span className="block text-xs text-muted-foreground">{w.code} · {TYPE_LABEL[w.type]}</span>
    </button>
  );

  const addSlot = (text: string, type: WarehouseType, outletId: string) =>
    canEdit ? (
      <button type="button" onClick={() => setDraft(blank(type, outletId))} className="min-h-14 w-full max-w-xs rounded-lg border-2 border-dashed border-warning/50 bg-warning/5 px-3 text-sm font-medium text-warning">
        {text}. Add one
      </button>
    ) : (
      <p className="py-3 text-sm text-muted-foreground">{text}</p>
    );

  const addTypes: WarehouseType[] = hasMain ? ["BRANCH", "KITCHEN"] : ["MAIN", "BRANCH", "KITCHEN"];

  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-1 divide-y divide-border shadow-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Stat label="Warehouses" value={list.length} />
        <Stat label="Active" value={active.length} />
        <Stat label="Branches without a kitchen" value={noKitchen} warn={noKitchen > 0} />
      </Card>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <Card className="min-w-0 flex-1 shadow-sm">
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">How stock flows</h2>
                <p className="text-xs text-muted-foreground">Goods move down from the main warehouse. Demands go back up. Select one to {canEdit ? "edit" : "see"} it.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {list.length > active.length && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Switch checked={showInactive} onCheckedChange={setShowInactive} />
                    Show inactive ({list.length - active.length})
                  </label>
                )}
                {canEdit && <Button size="sm" onClick={() => setDraft(blank("BRANCH", visibleOutlets[0]?.id ?? ""))}><Plus className="mr-1 h-4 w-4" />Add warehouse</Button>}
              </div>
            </div>

            <div className="flex flex-col items-center gap-2">
              {tree.mains.length ? tree.mains.map(node) : addSlot("No main warehouse yet", "MAIN", "")}
            </div>
            <Connector label="Delivery challan" />
            <div className="grid gap-4 border-t-2 border-border pt-4 sm:grid-cols-2">
              {tree.branches.map((b) => (
                <div key={b.id || "unassigned"} className="flex flex-col items-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                  <p className="self-start text-sm font-semibold">{b.name}</p>
                  {b.stores.length ? b.stores.map(node) : b.id && addSlot("No branch store yet", "BRANCH", b.id)}
                  <Connector label="Transfer" />
                  {b.kitchens.length ? b.kitchens.map(node) : b.id && addSlot("No kitchen yet", "KITCHEN", b.id)}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Above the tree on a phone, so a tap shows the form without scrolling. */}
        <aside aria-label="Warehouse details" className={cn("w-full lg:sticky lg:top-0 lg:w-80 lg:shrink-0", draft && "max-lg:order-first")}>
          <Card className={cn("shadow-sm", draft && "border-primary/30")}>
            <CardContent className="space-y-4 p-4">
              {!draft ? (
                <p className="text-sm text-muted-foreground">Select a warehouse to see its details.</p>
              ) : (
                <>
                  <div>
                    <h2 className="break-words text-base font-semibold">{draft.id ? draft.name || "Warehouse" : "New warehouse"}</h2>
                    <p className="text-xs text-muted-foreground">
                      {draft.type === "MAIN" ? "Supplies every branch." : `${TYPE_LABEL[draft.type]} · ${outlets.find((o) => o.id === draft.outletId)?.name ?? "no outlet"}`}
                    </p>
                  </div>
                  <fieldset disabled={!canEdit} className="space-y-3">
                    {!draft.id && (
                      <div className="flex flex-wrap gap-2">
                        {addTypes.map((t) => (
                          <Button key={t} type="button" size="sm" variant={draft.type === t ? "default" : "outline"} aria-pressed={draft.type === t} onClick={() => set("type", t)}>
                            {TYPE_LABEL[t]}
                          </Button>
                        ))}
                      </div>
                    )}
                    <Field id="wh-name" label="Name"><Input id="wh-name" value={draft.name} onChange={(e) => set("name", e.target.value)} /></Field>
                    <Field id="wh-address" label="Address"><Textarea id="wh-address" rows={2} value={draft.address} onChange={(e) => set("address", e.target.value)} /></Field>
                    <Field id="wh-code" label="Code"><Input id="wh-code" placeholder="Auto-generated if blank" value={draft.code} onChange={(e) => set("code", e.target.value)} /></Field>
                    {draft.type !== "MAIN" && (
                      <div className="space-y-1.5">
                        <Label htmlFor="wh-outlet">Outlet</Label>
                        <Select value={draft.outletId} onValueChange={(v) => set("outletId", v)} disabled={!canEdit}>
                          <SelectTrigger id="wh-outlet"><SelectValue placeholder="Choose the outlet" /></SelectTrigger>
                          <SelectContent>{outlets.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    )}
                    {draft.id && (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
                        <div>
                          <Label htmlFor="wh-active">Active</Label>
                          <p className="text-xs text-muted-foreground">Off takes it off this list and out of purchases and transfers.</p>
                        </div>
                        <Switch id="wh-active" checked={draft.isActive} onCheckedChange={(c) => set("isActive", c)} disabled={!canEdit} />
                      </div>
                    )}
                  </fieldset>
                  <div className="flex flex-wrap justify-end gap-2">
                    {canEdit && draft.id && draft.isActive && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className="mr-auto text-destructive hover:text-destructive"><Trash2 className="mr-1 h-4 w-4" />Delete</Button></AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete {draft.name}?</AlertDialogTitle>
                            <AlertDialogDescription>It becomes inactive. A warehouse that still holds stock cannot be deleted.</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => remove(draft.id!)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    <Button variant="outline" size="sm" onClick={() => setDraft(null)}>{canEdit ? "Cancel" : "Close"}</Button>
                    {canEdit && <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : draft.id ? "Save" : "Add"}</Button>}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
