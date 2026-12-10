import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type Segment = "vip" | "new" | "atRisk" | "regular" | "lost";

/** Label and colour of each customer group. Tokens only; status colours keep their meaning. */
export const SEGMENT_META: Record<Segment, { label: string; tone: string }> = {
  vip: { label: "VIP", tone: "bg-warning/15 text-warning border-warning/30" },
  new: { label: "New", tone: "bg-info/10 text-info border-info/30" },
  atRisk: { label: "At risk", tone: "bg-destructive/10 text-destructive border-destructive/30" },
  regular: { label: "Regular", tone: "bg-muted text-muted-foreground border-border" },
  lost: { label: "Lost", tone: "bg-foreground text-background border-foreground" },
};

export const SEGMENT_ORDER: Segment[] = ["vip", "new", "atRisk", "regular", "lost"];

export function SegmentBadge({ segment, className }: { segment: Segment | null | undefined; className?: string }) {
  if (!segment) return <span className="text-xs text-muted-foreground whitespace-nowrap">No orders</span>;
  const meta = SEGMENT_META[segment];
  return (
    <Badge variant="outline" className={cn("rounded-full px-2 py-0 text-[11px] font-semibold", meta.tone, className)}>
      {meta.label}
    </Badge>
  );
}
