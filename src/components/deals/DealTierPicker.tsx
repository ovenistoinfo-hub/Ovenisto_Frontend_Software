import { useQuery } from "@tanstack/react-query";
import { DealChip } from "@/components/deals/DealChip";
import { DEFAULT_TIER_NAMES, loyaltyService } from "@/services/loyalty.service";

interface Props {
  value: string[];
  onChange: (tiers: string[]) => void;
  /** A branch Admin/Manager can read their branch's tier names; Super Admin has no branch, so the default names are offered. */
  canLoadBranchTiers: boolean;
}

/** The loyalty tiers a deal is for. None picked = everyone. */
export function DealTierPicker({ value, onChange, canLoadBranchTiers }: Props) {
  const { data: cfg } = useQuery({
    queryKey: ["loyalty-settings"],
    queryFn: () => loyaltyService.getSettings(),
    enabled: canLoadBranchTiers,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const names = cfg ? cfg.tiers.map((t) => t.name) : DEFAULT_TIER_NAMES;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  // A tier saved on the deal but since renamed/removed must stay visible so it can be unticked.
  const options = [...names, ...value.filter((v) => !names.some((n) => same(n, v)))];

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((name) => {
        const on = value.some((v) => same(v, name));
        return <DealChip key={name} on={on} onClick={() => onChange(on ? value.filter((v) => !same(v, name)) : [...value, name])}>{name}</DealChip>;
      })}
    </div>
  );
}
