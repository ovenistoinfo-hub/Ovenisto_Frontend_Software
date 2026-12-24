import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Ban, History, LogIn, RotateCcw, ShieldAlert, ShieldCheck, ShieldX, UserCog, UserPlus, Wifi } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { activityTime, groupActivity } from "@/lib/accountActivity";
import { cn } from "@/lib/utils";
import { userService } from "@/services/user.service";

const TONE = {
  bad: "text-destructive bg-destructive/10",
  good: "text-success bg-success/10",
  warn: "text-warning bg-warning/10",
  main: "text-primary bg-primary/10",
  plain: "text-muted-foreground bg-muted",
};

/** Icon and tone per action, so a suspension or a refused sign-in is found at a glance. */
function actionLook(action: string) {
  if (action === "login_failed" || action === "login_blocked") return { Icon: ShieldAlert, tone: TONE.bad };
  if (action === "login") return { Icon: LogIn, tone: TONE.plain };
  if (action === "account_suspended") return { Icon: Ban, tone: TONE.warn };
  if (action === "account_reactivated" || action === "reactivation_requested") return { Icon: RotateCcw, tone: TONE.good };
  if (action === "account_created" || action === "account_requested") return { Icon: UserPlus, tone: TONE.main };
  if (action === "approval_approved") return { Icon: ShieldCheck, tone: TONE.good };
  if (action === "approval_rejected") return { Icon: ShieldX, tone: TONE.bad };
  if (action.startsWith("network_")) return { Icon: Wifi, tone: TONE.warn };
  return { Icon: UserCog, tone: TONE.main };
}

const PAGE_SIZE = 20;

const PERIODS = [["all", "All time"], ["1", "Today"], ["7", "7 days"], ["30", "30 days"]] as const;
const TYPES = [["all", "All activity"], ["signins", "Sign-ins"], ["problems", "Failed sign-ins"], ["changes", "Account changes"]] as const;

/** The PKT date, `back` days ago. */
const pktDay = (back: number) => new Date(Date.now() + 5 * 3600_000 - back * 86_400_000).toISOString().slice(0, 10);

/** "Activity" (client PDF): who did what to login accounts, and every sign-in. Super Admin and Admin. */
export function AccountActivity() {
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState("all");
  const [type, setType] = useState("all");
  const filters = {
    ...(period !== "all" && { from: pktDay(Number(period) - 1), to: pktDay(0) }),
    ...(type !== "all" && { type }),
  };
  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ["account-activity", page, filters],
    queryFn: () => userService.getActivity(page, PAGE_SIZE, filters),
    placeholderData: keepPreviousData,
  });
  const days = groupActivity(data?.data ?? []);
  const totalPages = data?.meta?.totalPages ?? 1;

  return (
    <Card className="overflow-hidden motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both [animation-delay:120ms]">
      <CardHeader className="pb-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" /> Activity</CardTitle>
            <CardDescription>{data?.meta ? `${data.meta.total} ${data.meta.total === 1 ? "activity" : "activities"}` : "Newest first"}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={period} onValueChange={(v) => { setPeriod(v); setPage(1); }}>
              <TabsList className="h-9">
                {PERIODS.map(([v, label]) => <TabsTrigger key={v} value={v} className="text-xs motion-safe:active:scale-95">{label}</TabsTrigger>)}
              </TabsList>
            </Tabs>
            <Select value={type} onValueChange={(v) => { setType(v); setPage(1); }}>
              <SelectTrigger className="h-9 w-44 text-xs" aria-label="Activity type"><SelectValue /></SelectTrigger>
              <SelectContent>{TYPES.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {isLoading ? (
          <div className="space-y-2" role="status" aria-label="Loading activity">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
          </div>
        ) : isError ? (
          <p className="text-sm text-destructive py-6 text-center">Couldn't load the activity. Refresh to try again.</p>
        ) : days.length === 0 ? (
          <div className="py-8 text-center motion-safe:animate-in fade-in duration-500">
            <History className="h-8 w-8 mx-auto text-muted-foreground" />
            <p className="text-sm font-medium mt-2">{period === "all" && type === "all" ? "No activity yet" : "Nothing matches these filters"}</p>
          </div>
        ) : (
          <div className={cn("rounded-lg border overflow-hidden transition-opacity md:max-h-[max(16rem,calc(100dvh-34rem))] md:overflow-y-auto", isFetching && "opacity-70")}>
            {days.map((day) => (
              <section key={day.key} aria-label={day.label}>
                <h3 className="md:sticky md:top-0 z-10 bg-muted px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{day.label}</h3>
                <ul className="divide-y divide-border">
                  {day.rows.map((a, i) => {
                    const { Icon, tone } = actionLook(a.action);
                    // A wrong password has no known actor: lead with the account it was tried on.
                    const who = a.actorName === "Unknown" ? a.targetName ?? a.actorName : a.actorName;
                    return (
                      <li
                        key={a.id}
                        className="group px-3 py-2.5 flex items-center gap-3 hover:bg-muted/40 transition-colors motion-safe:animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both"
                        style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}
                      >
                        <span className={cn("h-9 w-9 shrink-0 rounded-xl flex items-center justify-center motion-safe:transition-transform motion-safe:group-hover:scale-105", tone)}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold break-words">
                            {a.targetName && a.targetName !== who ? a.targetName : who}
                            {a.count > 1 && <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground" title={`${a.count} times in a row`}>{a.count}x</span>}
                          </p>
                          <p className="text-xs text-muted-foreground break-words">
                            {a.summary}{a.targetName && a.targetName !== who && who !== "System" ? ` · by ${who}` : ""}
                          </p>
                        </div>
                        <time dateTime={a.createdAt} className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">{activityTime(a.createdAt)}</time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 pt-3">
            <span className="text-xs text-muted-foreground mr-auto">Page {page} of {totalPages}</span>
            <Button size="sm" variant="outline" className="motion-safe:active:scale-95" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Newer</Button>
            <Button size="sm" variant="outline" className="motion-safe:active:scale-95" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Older</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
