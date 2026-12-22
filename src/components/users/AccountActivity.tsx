import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { History, LogIn, ShieldAlert, ShieldCheck, UserCog } from "lucide-react";
import { cn } from "@/lib/utils";
import { userService } from "@/services/user.service";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Icon and tone per action; failed or refused sign-ins stand out. */
function actionLook(action: string) {
  if (action === "login_failed" || action === "login_blocked") return { Icon: ShieldAlert, tone: "text-destructive bg-destructive/10" };
  if (action === "login") return { Icon: LogIn, tone: "text-muted-foreground bg-muted" };
  if (action.startsWith("approval_")) return { Icon: ShieldCheck, tone: "text-primary bg-primary/10" };
  return { Icon: UserCog, tone: "text-muted-foreground bg-muted" };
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
  const rows = data?.data ?? [];
  const totalPages = data?.meta?.totalPages ?? 1;

  return (
    <Card className="overflow-hidden motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both [animation-delay:120ms]">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" /> Activity</CardTitle>
        <CardDescription>{data?.meta ? `${data.meta.total} ${data.meta.total === 1 ? "activity" : "activities"}` : "Newest first"}</CardDescription>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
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
      </CardHeader>
      <CardContent className="pt-0">
        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading activity…</p>
        ) : isError ? (
          <p className="text-sm text-destructive py-6 text-center">Couldn't load the activity. Refresh to try again.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">{period === "all" && type === "all" ? "No activity yet." : "Nothing matches these filters."}</p>
        ) : (
          <ul className={cn("divide-y divide-border rounded-lg border transition-opacity md:max-h-[max(16rem,calc(100dvh-35rem))] md:overflow-y-auto", isFetching && "opacity-70")}>
            {rows.map((a, i) => {
              const { Icon, tone } = actionLook(a.action);
              return (
                <li
                  key={a.id}
                  className="px-3 py-2.5 flex items-start gap-3 hover:bg-muted/30 transition-colors motion-safe:animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both"
                  style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}
                >
                  <span className={cn("h-8 w-8 shrink-0 rounded-lg flex items-center justify-center", tone)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <span className="font-semibold">{a.actorName}</span>
                      {a.targetName && a.targetName !== a.actorName ? <span className="text-muted-foreground"> · {a.targetName}</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground break-words">{a.summary}</p>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">{when(a.createdAt)}</span>
                </li>
              );
            })}
          </ul>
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
