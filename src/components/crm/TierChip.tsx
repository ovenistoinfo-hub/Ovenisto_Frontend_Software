import { Award } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** A customer's loyalty tier and points; renders nothing when the branch has points off or the customer has none yet. */
export function TierChip({ loyalty, showPoints = true }: { loyalty?: { tier: string; points: number } | null; showPoints?: boolean }) {
  if (!loyalty) return null;
  return (
    <Badge variant="outline" className="gap-1 text-[11px] font-medium">
      <Award className="h-3 w-3" />
      {loyalty.tier}
      {showPoints && <span className="text-muted-foreground">· {loyalty.points.toLocaleString()} pts</span>}
    </Badge>
  );
}
