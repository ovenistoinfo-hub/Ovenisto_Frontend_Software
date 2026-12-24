import { useMemo, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Check, ChevronRight, HeartHandshake, Phone, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useOutletFilter } from "@/hooks/useOutletFilter";
import { useOrderEvents } from "@/hooks/use-order-events";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { crmService, type CallRow, type CrmOverview } from "@/services/crm.service";
import { FollowUpDialog } from "@/components/crm/FollowUpDialog";
import { formatDateLabel } from "@/components/ui/date-picker";
import { toast } from "sonner";
import { OutletFilterSelect } from "@/components/OutletFilterSelect";
import { SEGMENT_META, SEGMENT_ORDER, SegmentBadge, type Segment } from "@/components/crm/SegmentBadge";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DatePicker } from "@/components/ui/date-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { cn, formatPakistaniPhone } from "@/lib/utils";

/** "YYYY-MM-DD" from local Y/M/D parts (never toISOString, which shifts the day in Pakistan). */
function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Preset = "Today" | "This Week" | "This Month" | "Custom";

function presetRange(p: Exclude<Preset, "Custom">): { from: string; to: string } {
  const now = new Date();
  if (p === "Today") return { from: toYmd(now), to: toYmd(now) };
  if (p === "This Week") {
    const from = new Date(now);
    from.setDate(from.getDate() - 6);
    return { from: toYmd(from), to: toYmd(now) };
  }
  return { from: toYmd(new Date(now.getFullYear(), now.getMonth(), 1)), to: toYmd(now) };
}

/** "Today", "Tomorrow", or the date; an earlier day reads "Overdue". */
function dueLabel(dueDate: string): string {
  const now = new Date();
  const today = toYmd(now);
  const tomorrow = toYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (dueDate < today) return `Overdue, ${formatDateLabel(dueDate)}`;
  if (dueDate === today) return "Today";
  if (dueDate === tomorrow) return "Tomorrow";
  return formatDateLabel(dueDate);
}

/** Tiny trend line for a group tile. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 32" className="h-8 w-full text-primary" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function ruleText(id: Segment | "all", c: CrmOverview["config"]): string {
  switch (id) {
    case "all": return "Ordered here";
    case "vip": return c.vipSpend ? `${c.vipOrders}+ orders or Rs. ${c.vipSpend.toLocaleString()} spent` : `${c.vipOrders} or more orders`;
    case "new": return `First order in ${c.newDays} days`;
    case "atRisk": return `Quiet for ${c.atRiskDays} to ${c.lostDays} days`;
    case "lost": return `Quiet for over ${c.lostDays} days`;
    default: return "Everyone else";
  }
}

const BAR_TONE: Record<Segment, string> = {
  vip: "bg-warning",
  new: "bg-info",
  atRisk: "bg-destructive",
  regular: "bg-muted-foreground/50",
  lost: "bg-foreground",
};

const CRM = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { settings } = useData();
  const { outletId, setOutletId, outlets, isSuperAdmin } = useOutletFilter();
  const currency = settings.currency || "Rs.";
  const money = (n: number) => `${currency} ${Math.round(n).toLocaleString()}`;

  const [followUpFor, setFollowUpFor] = useState<{ id: string; name: string } | null>(null);
  const markDone = useMutation({
    mutationFn: (followUpId: string) => crmService.setFollowUpStatus(followUpId, "done"),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["crm-overview"] }); queryClient.invalidateQueries({ queryKey: ["crm-follow-ups"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not mark it done"),
  });

  const [preset, setPreset] = useState<Preset>("This Month");
  const [range, setRange] = useState(() => presetRange("This Month"));
  const choosePreset = (p: Exclude<Preset, "Custom">) => { setPreset(p); setRange(presetRange(p)); };

  const { data, isLoading, isError } = useQuery({
    queryKey: ["crm-overview", outletId, range.from, range.to],
    queryFn: () => crmService.getOverview(range),
    enabled: !!range.from && !!range.to,
  });

  // Push-first refresh: an order event, plus a slow poll as the safety net.
  const refresh = useCallback(() => { queryClient.invalidateQueries({ queryKey: ["crm-overview"] }); }, [queryClient]);
  useOrderEvents(refresh);
  useVisiblePolling(refresh, 180_000);

  const counts = data?.segments.counts;
  const chart = useMemo(
    () => (data?.report.trend ?? []).map((t) => ({ label: t.date.slice(5).replace("-", "/"), newCustomers: t.newCustomers })),
    [data],
  );
  const tiles: (Segment | "all")[] = ["all", "vip", "new", "atRisk", "lost"];
  const canEditRules = !!user && user.role !== "Super Admin";
  const bySize = counts ? [...SEGMENT_ORDER].sort((a, b) => counts[b] - counts[a]) : SEGMENT_ORDER;

  const goList = (seg: Segment | "all") => navigate(seg === "all" ? "/customers" : `/customers?segment=${seg}`);

  return (
    <div className="space-y-6">
      <FollowUpDialog customer={followUpFor} onClose={() => setFollowUpFor(null)} />
      <PageHeader
        icon={<HeartHandshake className="h-5 w-5" />}
        title="CRM"
        subtitle="Know your customers, who to call, and how they are doing"
        actions={
          <div className="flex items-center gap-2">
            {isSuperAdmin && <OutletFilterSelect outletId={outletId} setOutletId={setOutletId} outlets={outlets} isSuperAdmin={isSuperAdmin} />}
            <Button variant="outline" asChild><Link to="/customers"><Users className="h-4 w-4 mr-2" />All customers</Link></Button>
          </div>
        }
      />

      {isError && (
        <Card className="border-destructive/40"><CardContent className="py-6 text-sm text-destructive">Could not load the CRM. Try again in a moment.</CardContent></Card>
      )}

      {/* Customer groups today */}
      <section className="space-y-3" aria-label="Customer groups today">
        <div>
          <h2 className="text-base font-semibold">Customer groups today</h2>
          <p className="text-xs text-muted-foreground">Where every customer stands right now. Not affected by the dates in the report below.</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {isLoading || !data || !counts
            ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)
            : tiles.map((id) => {
                const label = id === "all" ? "All customers" : SEGMENT_META[id].label;
                const delta = data.segments.delta[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goList(id)}
                    className="text-left rounded-xl border border-border bg-card p-4 shadow-sm transition-all hover:border-primary/40 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
                      <span className={cn("text-[11px] font-semibold tabular-nums", delta < 0 ? "text-destructive" : "text-muted-foreground")} title="Change in the last 30 days">
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    </div>
                    <p className="mt-1 text-3xl font-semibold tabular-nums">{counts[id].toLocaleString()}</p>
                    <p className="text-xs text-muted-foreground">{ruleText(id, data.config)}</p>
                    <div className="mt-2"><Sparkline values={data.segments.trend[id]} /></div>
                    <p className="mt-1 text-xs font-medium text-primary flex items-center">Open list in Customers<ChevronRight className="h-3 w-3 ml-0.5" /></p>
                  </button>
                );
              })}
        </div>
      </section>

      {/* Who to call */}
      <Card className="shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle>Who to call</CardTitle>
          <p className="text-xs text-muted-foreground">Planned calls first, then At risk and Lost customers who spent the most.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {isLoading || !data ? (
            <Skeleton className="h-40 rounded-lg" />
          ) : data.whoToCall.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Nobody to call right now. No customer has gone quiet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead className="text-right">Quiet for</TableHead>
                  <TableHead className="text-right">Total spent</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.whoToCall.map((r: CallRow) => (
                  <TableRow key={r.followUp?.id ?? r.customerId} className="cursor-pointer" onClick={() => navigate(`/customers/${r.customerId}`)}>
                    <TableCell>
                      <p className="font-medium">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{r.followUp ? r.followUp.reason : formatPakistaniPhone(r.phone) || "No phone"}</p>
                      {r.followUp && <p className="text-xs text-muted-foreground">{formatPakistaniPhone(r.phone) || "No phone"}</p>}
                    </TableCell>
                    <TableCell><SegmentBadge segment={r.segment} /></TableCell>
                    <TableCell className="text-right tabular-nums">{r.daysQuiet === null ? "—" : `${r.daysQuiet} days`}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.totalSpent)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {r.followUp ? (
                          <>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", r.followUp.overdue ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-border bg-muted text-muted-foreground")}>{dueLabel(r.followUp.dueDate)}</span>
                            <Button variant="outline" size="sm" disabled={markDone.isPending} onClick={() => markDone.mutate(r.followUp!.id)}><Check className="h-3 w-3 mr-1" />Done</Button>
                          </>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => setFollowUpFor({ id: r.customerId, name: r.name })}>Follow up</Button>
                        )}
                        {r.phone && (
                          <Button variant="outline" size="sm" asChild>
                            <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${r.name}`}><Phone className="h-3 w-3" /></a>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Who your customers are */}
      <Card className="shadow-sm">
        <CardHeader className="pb-3 flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>Who your customers are</CardTitle>
            <p className="text-xs text-muted-foreground">Customers with a saved profile who ordered here, by group.</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums">{(counts?.all ?? 0).toLocaleString()}</p>
            {canEditRules && <Link to="/settings/crm" className="text-xs font-medium text-primary hover:underline">Change the rules</Link>}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading || !data || !counts ? (
            <Skeleton className="h-32 rounded-lg" />
          ) : counts.all === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No customer has a completed order yet.</p>
          ) : (
            <>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label="Customers by group">
                {bySize.map((s) => <div key={s} className={cn("h-full", BAR_TONE[s])} style={{ width: `${(counts[s] / counts.all) * 100}%` }} />)}
              </div>
              <ul className="divide-y divide-border/60">
                {bySize.map((s) => (
                  <li key={s} className="flex items-center gap-3 py-2 text-sm">
                    <SegmentBadge segment={s} className="w-16 justify-center" />
                    <span className="flex-1 text-muted-foreground">{ruleText(s, data.config)}</span>
                    <span className="font-semibold tabular-nums">{counts[s].toLocaleString()}</span>
                    <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{Math.round((counts[s] / counts.all) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      {/* Loyalty tiers: only when the branch has points on */}
      {data?.loyalty && (
        <Card className="shadow-sm">
          <CardHeader className="pb-3 flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle>Loyalty tiers</CardTitle>
              <p className="text-xs text-muted-foreground">Members by tier, and points earned and spent in the dates above.</p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold tabular-nums">{data.loyalty.members.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">members</p>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y divide-border/60">
              {data.loyalty.tiers.map((t) => (
                <li key={t.name} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex-1 font-medium">{t.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{t.points.toLocaleString()} pts held</span>
                  <span className="w-12 text-right font-semibold tabular-nums">{t.customers.toLocaleString()}</span>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border/70 p-3"><p className="text-xs text-muted-foreground">Points earned</p><p className="text-xl font-semibold tabular-nums">{data.loyalty.earned.toLocaleString()}</p></div>
              <div className="rounded-lg border border-border/70 p-3"><p className="text-xs text-muted-foreground">Points spent</p><p className="text-xl font-semibold tabular-nums">{data.loyalty.spent.toLocaleString()}</p></div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Customer report */}
      <Card className="shadow-sm">
        <CardHeader className="pb-3 space-y-3">
          <div>
            <CardTitle>Customer report</CardTitle>
            <p className="text-xs text-muted-foreground">How customers behaved in the dates you pick. Counts everyone who ordered, including guests without a saved profile. Up to 1 year at a time.</p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex w-full items-center p-0.5 rounded-lg bg-muted/60 border border-border/60 shadow-sm sm:inline-flex sm:w-auto [&>button]:justify-center max-sm:[&>button]:grow max-sm:[&>button]:whitespace-nowrap max-sm:[&>button]:px-1.5">
              {(["Today", "This Week", "This Month"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => choosePreset(p)}
                  className={cn("px-3 py-2 sm:py-1.5 text-xs font-medium rounded-md transition-all", preset === p ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground")}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="flex w-full items-center gap-1.5 sm:inline-flex sm:w-auto">
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={range.from} onChange={(v) => { setRange((r) => ({ ...r, from: v })); setPreset("Custom"); }} placeholder="Start date" className="h-8 text-xs bg-background" /></div>
              <span className="text-xs text-muted-foreground font-medium px-0.5">to</span>
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={range.to} onChange={(v) => { setRange((r) => ({ ...r, to: v })); setPreset("Custom"); }} min={range.from} placeholder="End date" className="h-8 text-xs bg-background" /></div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading || !data ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}</div>
              <Skeleton className="h-56 rounded-xl" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { label: "New customers", value: data.report.newCustomers.toLocaleString(), sub: `${data.report.totalCustomersActive.toLocaleString()} ordered in this period` },
                  { label: "Returning customers", value: data.report.returningCustomers.toLocaleString(), sub: `${data.report.repeatRatePct}% repeat rate` },
                  { label: "Revenue from customers", value: money(data.report.totalRevenue), sub: `${data.report.totalOrders.toLocaleString()} orders` },
                  { label: "Average order", value: money(data.report.avgOrderValue), sub: "per order in this period" },
                ].map((t) => (
                  <div key={t.label} className="rounded-lg border border-border/60 bg-muted/20 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t.label}</p>
                    <p className="mt-0.5 text-2xl font-semibold tabular-nums">{t.value}</p>
                    <p className="text-xs text-muted-foreground">{t.sub}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-border/60 p-4">
                <p className="text-sm font-semibold">New customers per day</p>
                <p className="text-xs text-muted-foreground mb-3">Their first order was on that day.</p>
                {chart.every((c) => c.newCustomers === 0) ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">No new customers in this period.</p>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chart} margin={{ top: 10, right: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} axisLine={{ stroke: "hsl(var(--border))" }} tickLine={false} interval="preserveStartEnd" />
                        <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} />
                        <Line type="monotone" dataKey="newCustomers" name="New customers" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">Customer habits</p>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: "Busiest day", h: data.report.habits.busiestDay, sub: "of orders" },
                    { label: "Busiest time", h: data.report.habits.busiestTime, sub: "of orders" },
                    { label: "Favourite category", h: data.report.habits.favouriteCategory, sub: "of sales" },
                  ].map((x) => (
                    <div key={x.label} className="rounded-lg border border-border/60 bg-muted/20 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{x.label}</p>
                      <p className="mt-0.5 text-lg font-semibold">{x.h?.label ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">{x.h ? `${x.h.pct}% ${x.sub}` : "No orders in this period"}</p>
                    </div>
                  ))}
                  <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Orders per customer</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums">{data.report.ordersPerCustomer}</p>
                    <p className="text-xs text-muted-foreground">{data.report.totalOrders.toLocaleString()} orders, {data.report.totalCustomersActive.toLocaleString()} customers</p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border/60 overflow-hidden overflow-x-auto">
                <div className="px-4 pt-3 text-sm font-semibold">Top customers by spend</div>
                <p className="px-4 pb-2 text-xs text-muted-foreground">In this period.</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">#</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead>Group</TableHead>
                      <TableHead className="text-right">Orders</TableHead>
                      <TableHead className="text-right">Spent</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.report.topCustomers.length === 0 ? (
                      <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No customer activity in this period.</TableCell></TableRow>
                    ) : data.report.topCustomers.map((t, i) => (
                      <TableRow key={t.customerId ?? `${t.name}-${i}`} className={t.customerId ? "cursor-pointer" : undefined} onClick={() => t.customerId && navigate(`/customers/${t.customerId}`)}>
                        <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="font-medium">{t.name}</TableCell>
                        <TableCell>{t.segment ? <SegmentBadge segment={t.segment} /> : <span className="text-xs text-muted-foreground">{t.isNew ? "New" : "Returning"}</span>}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.orders}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(t.spent)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default CRM;
