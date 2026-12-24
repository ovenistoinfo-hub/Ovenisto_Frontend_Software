import { useQuery } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { DEFAULT_TIER_NAMES, loyaltyService } from "@/services/loyalty.service";

interface Props {
  value: string[];
  onChange: (tiers: string[]) => void;
  /** A branch Admin/Manager can read their branch's tier names; Super Admin has no branch, so the default names are offered. */
  canLoadBranchTiers: boolean;
}

/** "Who can use it": everyone, or only members of the chosen loyalty tiers. */
export function DealTierPicker({ value, onChange, canLoadBranchTiers }: Props) {
  const { data: cfg } = useQuery({
    queryKey: ["loyalty-settings"],
    queryFn: () => loyaltyService.getSettings(),
    enabled: canLoadBranchTiers,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const names = cfg ? cfg.tiers.map((t) => t.name) : DEFAULT_TIER_NAMES;
  // A tier saved on the deal but since renamed/removed must stay visible so it can be unticked.
  const options = [...names, ...value.filter((v) => !names.some((n) => n.toLowerCase() === v.toLowerCase()))];
  const everyone = value.length === 0;
  const toggle = (name: string, on: boolean) => {
    const next = on ? [...value, name] : value.filter((v) => v.toLowerCase() !== name.toLowerCase());
    if (next.length > 0) onChange(next); // to allow everyone, use the Everyone card (an empty list would silently switch it)
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { id: "everyone", label: "Everyone", sub: "Any customer, including walk-ins", active: everyone },
          { id: "tiers", label: "Chosen loyalty tiers", sub: "Members only; a walk-in cannot use it", active: !everyone },
        ].map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id === "everyone" ? [] : value.length ? value : [options[options.length > 2 ? 2 : 0]])}
            className={cn(
              "rounded-lg border p-3 text-left text-foreground transition-colors",
              o.active ? "border-primary bg-primary/[0.06]" : "border-border hover:bg-muted/40",
            )}
          >
            <p className="text-sm font-semibold">{o.label}</p>
            <p className="text-xs text-muted-foreground">{o.sub}</p>
          </button>
        ))}
      </div>
      {!everyone && (
        <div className="flex flex-wrap gap-4">
          {options.map((name) => {
            const id = `deal-tier-${name}`;
            const checked = value.some((v) => v.toLowerCase() === name.toLowerCase());
            return (
              <div key={name} className="flex items-center gap-2">
                <Checkbox id={id} checked={checked} onCheckedChange={(c) => toggle(name, c === true)} />
                <Label htmlFor={id} className="text-sm">{name}</Label>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
