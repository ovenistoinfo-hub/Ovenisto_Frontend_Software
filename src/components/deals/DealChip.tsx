import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  on: boolean;
  onClick: () => void;
  icon?: LucideIcon;
  children: React.ReactNode;
}

/** One on/off choice in the deal form. */
export function DealChip({ on, onClick, icon: Icon, children }: Props) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all duration-150 motion-safe:active:scale-95",
        on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-muted/40 text-muted-foreground hover:border-primary/40 hover:bg-muted hover:text-foreground",
      )}>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
      {children}
    </button>
  );
}
