import { DealChip } from "@/components/deals/DealChip";
import { Store, Building2 } from "lucide-react";
import type { OutletRecord } from "@/services/outlet.service";

interface DealOutletPickerProps {
  outlets: OutletRecord[];
  isSuperAdmin: boolean;
  ownOutletId: string | null;
  /** Current selection — empty means "all branches" (chain-wide). Ignored
   *  (display-only) for a non-Super-Admin, whose deal is always scoped to
   *  their own outlet regardless of this value. */
  value: string[];
  onChange: (ids: string[]) => void;
}

/** Super Admin picks any set of outlets, or "All branches" (persists
 *  outletIds: []). Every other role is locked to their own outlet — shown
 *  read-only here, and enforced again server-side regardless of what this
 *  component renders (defence in depth, not the security boundary). */
export function DealOutletPicker({ outlets, isSuperAdmin, ownOutletId, value, onChange }: DealOutletPickerProps) {
  if (!isSuperAdmin) {
    const ownOutlet = outlets.find((o) => o.id === ownOutletId);
    return (
      <div className="flex items-center gap-2 rounded-md border border-border/70 bg-muted/25 px-3 py-2">
        <Store className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm text-foreground">
          {ownOutlet ? ownOutlet.name : "Your outlet"}
        </span>
        <span className="text-xs text-muted-foreground">— deals you publish only apply here</span>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <DealChip icon={Building2} on={value.length === 0} onClick={() => onChange([])}>All branches</DealChip>
      {outlets.map((outlet) => {
        const on = value.includes(outlet.id);
        return (
          <DealChip key={outlet.id} icon={Store} on={on} onClick={() => onChange(on ? value.filter((id) => id !== outlet.id) : [...value, outlet.id])}>
            {outlet.name}
          </DealChip>
        );
      })}
    </div>
  );
}
