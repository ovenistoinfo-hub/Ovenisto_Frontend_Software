import { useQuery } from "@tanstack/react-query";
import { Gift, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { menuService } from "@/services/menu.service";

export interface RewardRow { id?: string; menuItemId: string; variantId: string | null; points: string }

interface Props {
  rows: RewardRow[];
  onChange: (rows: RewardRow[]) => void;
  /** Rupees a customer spends to earn one point; null while those boxes are not filled in. */
  rupeesPerPoint: number | null;
  currency: string;
}

const MAX = 12;

/** Dishes a customer can take free for points. */
export function RewardRows({ rows, onChange, rupeesPerPoint, currency }: Props) {
  const { data: dishes = [], isLoading } = useQuery({ queryKey: ["reward-dishes"], queryFn: () => menuService.getMenuItems({ limit: 500 }) });
  const set = (i: number, patch: Partial<RewardRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      <div>
        <p className="flex items-center gap-1.5 text-sm font-medium"><Gift className="h-4 w-4 text-primary" /> Free items for points</p>
        <p className="text-xs text-muted-foreground">One per order, with at least one paid item, and never beside another discount.</p>
      </div>
      {rows.map((r, i) => {
        const dish = dishes.find((d) => d.id === r.menuItemId);
        const spend = rupeesPerPoint && Number(r.points) > 0 ? Math.ceil(Number(r.points) * rupeesPerPoint) : null;
        return (
          <div key={r.id ?? i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 p-2 transition-colors duration-200 hover:border-primary/40 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1">
            <Select value={r.menuItemId} onValueChange={(menuItemId) => set(i, { menuItemId, variantId: null })}>
              <SelectTrigger aria-label="Free dish" className="w-full sm:w-44"><SelectValue placeholder={isLoading ? "Loading dishes..." : "Pick a dish"} /></SelectTrigger>
              <SelectContent>{dishes.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
            </Select>
            {!!dish?.variants?.length && (
              <Select value={r.variantId ?? ""} onValueChange={(variantId) => set(i, { variantId })}>
                <SelectTrigger aria-label="Size" className="w-28"><SelectValue placeholder="Pick a size" /></SelectTrigger>
                <SelectContent>{dish.variants.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent>
              </Select>
            )}
            <Input aria-label="Points needed" className="w-20" inputMode="numeric" placeholder="500" value={r.points} onChange={(e) => set(i, { points: e.target.value.replace(/\D/g, "").slice(0, 7) })} />
            <span className="text-xs text-muted-foreground">points</span>
            {spend !== null && <span className="order-last w-full text-xs text-muted-foreground">Earned by spending about {currency} {spend.toLocaleString()}</span>}
            <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label={`Remove ${dish?.name ?? "reward"}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" className="transition-transform duration-150 motion-safe:active:scale-95" disabled={rows.length >= MAX} onClick={() => onChange([...rows, { menuItemId: "", variantId: null, points: "" }])}>
        <Plus className="mr-1 h-4 w-4" /> Add free item
      </Button>
    </div>
  );
}
