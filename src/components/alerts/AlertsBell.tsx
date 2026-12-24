import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNowStrict } from "date-fns";
import { Bell, BellOff, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import { useStaffAlerts } from "@/hooks/useStaffAlerts";
import { keepCurrent, keysOf, newAlerts } from "@/lib/alerts";
import { cn } from "@/lib/utils";
import { alertLink, alertMeta } from "./alertMeta";

/** The header bell. Renders nothing for a role that gets no alerts. */
export function AlertsBell() {
  const { user } = useAuth();
  // Keyed, so the next person on this browser starts from their own "seen" list.
  return <HeaderBell key={user?.id} />;
}

function HeaderBell() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const { data, isError, isFetching, refetch, enabled, userId } = useStaffAlerts();
  // shortcut: "seen" is per browser, so a phone and a PC count separately; store it on the server if that bothers anyone.
  const seenKey = `ovenisto_alerts_seen_${userId}`;
  const [seen, setSeen] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(seenKey) ?? "[]")); } catch { return new Set(); }
  });
  const [open, setOpen] = useState(false);

  const save = (next: Set<string>) => {
    localStorage.setItem(seenKey, JSON.stringify([...next]));
    setSeen(next);
  };
  useEffect(() => {
    if (!data) return;
    const next = keepCurrent(seen, data);
    if (next.size !== seen.size) save(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a fresh list can retire something
  }, [data]);

  if (!enabled) return null;
  const fresh = newAlerts(data ?? [], seen);
  const unseen = new Set(fresh.map((a) => a.id));
  const alerts = [...fresh, ...(data ?? []).filter((a) => !unseen.has(a.id))];

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) refetch();
    // Marked as seen on closing, so the new ones stay highlighted while the list is open.
    else if (data) save(keysOf(data));
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost" size="icon"
          className="group relative h-9 w-9 shrink-0 motion-safe:transition-transform motion-safe:active:scale-90"
          aria-label={unseen.size ? `Alerts, ${unseen.size} new` : "Alerts"}
        >
          {/* The key replays the ring each time the number changes. */}
          <Bell key={unseen.size} className={cn("h-4 w-4 origin-top", unseen.size ? "text-primary motion-safe:animate-bell-ring" : "text-muted-foreground motion-safe:group-hover:animate-bell-ring")} />
          {unseen.size > 0 && (
            <span key={`n${unseen.size}`} className="absolute top-0 right-0 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-semibold leading-4 text-center tabular-nums ring-2 ring-card motion-safe:animate-in zoom-in-0 duration-300">
              {unseen.size > 9 ? "9+" : unseen.size}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="w-[min(23rem,calc(100vw-1.5rem))] p-0 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b">
          <p className="text-sm font-semibold">Alerts</p>
          {unseen.size > 0 && <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs font-medium tabular-nums">{unseen.size} new</span>}
          {isFetching && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Refreshing" />}
        </div>
        {isError && <p className="px-4 py-3 text-sm text-destructive">Couldn't load the latest alerts.</p>}
        {alerts.length === 0 ? !isError && (
          <div className="py-10 text-center motion-safe:animate-in fade-in zoom-in-95 duration-300">
            <BellOff className="h-7 w-7 mx-auto text-muted-foreground" />
            <p className="text-sm font-medium mt-2">{data ? "Nothing needs you right now" : "Loading alerts…"}</p>
          </div>
        ) : (
          <ul className="max-h-[min(26rem,70dvh)] overflow-y-auto divide-y divide-border">
            {alerts.map((a, i) => {
              const { Icon, tone } = alertMeta[a.kind];
              const url = alertLink(a.kind, hasPermission);
              const isNew = unseen.has(a.id);
              const body = (
                <>
                  <span className={cn("h-9 w-9 shrink-0 rounded-lg flex items-center justify-center motion-safe:transition-transform motion-safe:group-hover:scale-110", tone)}><Icon className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold break-words">
                      {isNew && <span className="inline-block h-2 w-2 mr-1.5 rounded-full bg-primary align-middle motion-safe:animate-pulse-dot" aria-label="New" />}
                      {a.title}
                    </span>
                    <span className="block text-xs text-muted-foreground break-words">{a.detail}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5">
                      {[a.branch, a.at ? formatDistanceToNowStrict(new Date(a.at), { addSuffix: true }) : "Now"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {url && <ChevronRight className="h-4 w-4 shrink-0 self-center text-muted-foreground motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />}
                </>
              );
              const row = cn("group w-full text-left px-4 py-3 flex items-start gap-3", isNew && "bg-primary/5");
              return (
                <li key={a.id} className="motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-300 fill-mode-both" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                  {url
                    ? <button type="button" className={cn(row, "hover:bg-muted/60 transition-colors")} onClick={() => { onOpenChange(false); navigate(url); }}>{body}</button>
                    : <div className={row}>{body}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
