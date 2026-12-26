import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Check, CheckCircle2, Hourglass, MessageSquareHeart, Phone, Star, ThumbsDown, ThumbsUp, Wallet, X, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { OutletFilterSelect } from "@/components/OutletFilterSelect";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { useOutletFilter } from "@/hooks/useOutletFilter";
import { cn } from "@/lib/utils";
import { feedbackService, type ActionKind, type FeedbackAction, type FeedbackRecord, type FeedbackStatus } from "@/services/feedback.service";

type Filter = "new" | "awaiting_approval" | "resolved" | "all";

const KINDS: Record<ActionKind, string> = { call: "Called and said sorry", refund: "Refund", free_item: "Free item", discount: "Discount next time" };
const MAX_COST = 100_000;

const STATUS: Record<Exclude<FeedbackStatus, "none">, { label: string; tone: string }> = {
  new: { label: "To answer", tone: "bg-destructive/10 text-destructive border-destructive/30" },
  awaiting_approval: { label: "Waiting for approval", tone: "bg-warning/15 text-warning border-warning/30" },
  resolved: { label: "Settled", tone: "bg-success/10 text-success border-success/30" },
};

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";
const delay = (i: number) => ({ animationDelay: `${Math.min(i, 8) * 50}ms` });
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Stars({ label, n }: { label: string; n: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <span className="inline-flex" role="img" aria-label={`${n} of 5 stars`}>
        {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn("h-3.5 w-3.5", i <= n ? "fill-primary text-primary" : "text-muted-foreground/30")} />)}
      </span>
    </span>
  );
}

/** One line of the log: who did what, what it cost, and who allowed it. */
function ActionLine({ a, money }: { a: FeedbackAction; money: (n: number) => string }) {
  const refused = a.decision === "rejected";
  return (
    <li className="text-xs">
      <p className={cn("font-medium text-foreground", refused && "line-through decoration-muted-foreground/60")}>
        {KINDS[a.kind]}{a.cost > 0 && `, ${money(a.cost)}`}: <span className="font-normal">{a.note}</span>
      </p>
      <p className="text-muted-foreground">
        {a.byName}, {when(a.createdAt)}
        {a.kind !== "call" && a.decision !== "pending" && a.decidedByName && `. ${refused ? "Refused" : "Approved"} by ${a.decidedByName}${a.decisionNote ? `: ${a.decisionNote}` : ""}`}
      </p>
    </li>
  );
}

/** What was done about it. A Manager's refund, free item or discount goes to the Admin first. */
function ActionForm({ canApprove, busy, onSave }: { canApprove: boolean; busy: boolean; onSave: (b: { kind: ActionKind; note: string; cost: number }) => void }) {
  const [kind, setKind] = useState<ActionKind>("call");
  const [note, setNote] = useState("");
  const [cost, setCost] = useState("");
  const paid = kind !== "call";
  const ready = note.trim().length >= 3 && (!paid || Number(cost) > 0);
  return (
    <form className="space-y-2 rounded-lg border border-primary/30 bg-primary/[0.03] p-3" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ kind, note: note.trim(), cost: paid ? Number(cost) : 0 }); }}>
      <div className="flex flex-wrap gap-2">
        <Select value={kind} onValueChange={(v) => setKind(v as ActionKind)}>
          <SelectTrigger className="h-9 min-w-[11rem] flex-1 text-xs" aria-label="What was done"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(KINDS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
        </Select>
        {paid && (
          <Input
            className="h-9 w-32 text-xs" inputMode="numeric" placeholder="Cost (Rs.)" aria-label="What it costs the branch, in rupees" value={cost}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").replace(/^0+/, ""); if (Number(v) <= MAX_COST) setCost(v); }}
          />
        )}
      </div>
      <Textarea rows={2} maxLength={300} className="text-xs" placeholder="What did you do or offer?" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="submit" size="sm" className="w-full" disabled={!ready || busy}>
        {paid && !canApprove ? "Send to Admin for approval" : "Settle complaint"}
      </Button>
    </form>
  );
}

function FeedbackCard({ f, i, canApprove, showBranch, money }: { f: FeedbackRecord; i: number; canApprove: boolean; showBranch: boolean; money: (n: number) => string }) {
  const queryClient = useQueryClient();
  const [refusing, setRefusing] = useState(false);
  const [why, setWhy] = useState("");
  const done = {
    onSuccess: (message: string) => { toast.success(message); setRefusing(false); setWhy(""); },
    onError: (e: Error) => toast.error(e.message || "Couldn't save"),
    // Also after an error: someone else may have answered it first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  };
  const act = useMutation({ mutationFn: (b: { kind: ActionKind; note: string; cost: number }) => feedbackService.addAction(f.id, b), ...done });
  const decide = useMutation({ mutationFn: (approve: boolean) => feedbackService.decide(f.id, approve, approve ? undefined : why.trim()), ...done });
  const status = f.status === "none" ? null : STATUS[f.status];

  return (
    <Card className={cn("flex flex-col shadow-sm transition-all duration-200 hover:shadow-md motion-safe:hover:-translate-y-0.5", rise)} style={delay(i)}>
      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{f.order.customerName ?? "Customer"}</p>
            <p className="text-xs text-muted-foreground">
              {f.order.orderNumber}, {f.order.type}, {money(f.order.total)}{showBranch && f.outletName ? `, ${f.outletName}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">{when(f.createdAt)}{f.order.rider ? `. Rider: ${f.order.rider}` : ""}</p>
          </div>
          {status && <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold", status.tone)}>{status.label}</span>}
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Stars label="Overall" n={f.overall} />
          {f.delivery !== null && <Stars label="Delivery" n={f.delivery} />}
        </div>

        {(f.reasonText || f.items.length > 0) && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {f.reasonText && f.reasonText.split(", ").map((r) => (
              <span key={r} className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-0.5 font-medium text-destructive"><AlertTriangle className="h-3 w-3" aria-hidden />{r}</span>
            ))}
            {f.items.map((it) => {
              const Icon = it.liked ? ThumbsUp : ThumbsDown;
              return (
                <span key={it.orderItemId} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5", it.liked ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
                  <Icon className="h-3 w-3" aria-hidden /><span className="sr-only">{it.liked ? "Liked" : "Not good"}: </span>{it.name}
                </span>
              );
            })}
          </div>
        )}

        {f.comment && <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/40 px-3 py-2 text-xs text-foreground">{f.comment}</p>}

        {f.actions.length > 0 && <ul className="space-y-1.5 border-l-2 border-border pl-3">{f.actions.map((a) => <ActionLine key={a.id} a={a} money={money} />)}</ul>}

        <div className="mt-auto space-y-2">
          {f.status === "new" && f.order.phone && (
            <Button asChild size="sm" variant="outline" className="w-full">
              <a href={`tel:${f.order.phone}`}><Phone className="mr-1.5 h-3.5 w-3.5" />Call {f.order.phone}</a>
            </Button>
          )}
          {f.status === "new" && <ActionForm canApprove={canApprove} busy={act.isPending} onSave={act.mutate} />}

          {f.status === "awaiting_approval" && !canApprove && <p className="text-xs text-muted-foreground">The branch Admin has to approve this.</p>}
          {f.status === "awaiting_approval" && canApprove && (refusing ? (
            <div className="space-y-2">
              <Textarea rows={2} maxLength={300} className="text-xs" placeholder="Why not? (the Manager sees this)" aria-label="Why it is refused" value={why} onChange={(e) => setWhy(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => setRefusing(false)}>Back</Button>
                <Button size="sm" variant="destructive" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Refuse</Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate(true)}><Check className="mr-1 h-3.5 w-3.5" />Approve</Button>
              <Button size="sm" variant="outline" className="flex-1 text-destructive" disabled={decide.isPending} onClick={() => setRefusing(true)}><X className="mr-1 h-3.5 w-3.5" />Refuse</Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** What website customers said about their orders, and what the branch did about the complaints. */
export default function Feedback() {
  const { user } = useAuth();
  const { settings } = useData();
  const { outletId, setOutletId, outlets, isSuperAdmin } = useOutletFilter();
  const [picked, setFilter] = useState<Filter | null>(null);
  // No socket event for website feedback; the bell and this slow refresh keep an open tab current.
  const { data, isError, refetch } = useQuery({ queryKey: ["feedback", outletId], queryFn: feedbackService.list, refetchInterval: 180_000 });

  const canApprove = user?.role === "Admin" || user?.role === "Super Admin";
  const money = (n: number) => `${settings.currency || "Rs."} ${n.toLocaleString()}`;
  const rows = data?.rows ?? [];
  const count = (s: FeedbackStatus) => rows.filter((r) => r.status === s).length;
  // Until a tile is picked, open on what needs doing.
  const filter = picked ?? (count("new") === 0 && count("awaiting_approval") > 0 ? "awaiting_approval" : "new");
  const shown = rows
    .filter((r) => filter === "all" || r.status === filter)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const s = data?.summary;
  const most = Math.max(1, ...(s?.reasons.map((r) => r.count) ?? []));

  const tiles: { key: Filter; label: string; value: string; hint: string; icon: LucideIcon }[] = [
    { key: "new", label: "To answer", value: String(count("new")), hint: "Complaints nobody settled", icon: AlertTriangle },
    { key: "awaiting_approval", label: "To approve", value: String(count("awaiting_approval")), hint: "Waiting for the Admin", icon: Hourglass },
    { key: "resolved", label: "Settled", value: String(count("resolved")), hint: `${money(s?.compensation ?? 0)} given in ${s?.days ?? 30} days`, icon: CheckCircle2 },
    { key: "all", label: "All ratings", value: s?.average == null ? "–" : `${s.average} / 5`, hint: `${s?.count ?? 0} in ${s?.days ?? 30} days`, icon: Star },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<MessageSquareHeart className="h-5 w-5" />}
        title="Feedback"
        subtitle="What website customers said about their orders, and what was done about it"
        actions={<OutletFilterSelect outletId={outletId} setOutletId={setOutletId} outlets={outlets} isSuperAdmin={isSuperAdmin} />}
      />

      {isError && !data ? (
        <Card className="shadow-sm"><CardContent className="space-y-3 py-12 text-center">
          <p className="text-sm text-muted-foreground">Couldn't load the feedback.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </CardContent></Card>
      ) : !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-xl" />)}</div>
        </div>
      ) : (
        <>
          {/* Tiles double as filters */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.map((t, i) => (
              <button
                key={t.key} type="button" aria-pressed={filter === t.key} onClick={() => setFilter(t.key)} style={delay(i)}
                className={cn(
                  "flex items-start justify-between gap-2 rounded-xl border bg-card p-3.5 text-left shadow-sm transition-all duration-200 hover:border-primary/40 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98]", rise,
                  filter === t.key ? "border-primary ring-2 ring-primary/20" : "border-border/70",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-muted-foreground">{t.label}</span>
                  <span className="block text-xl font-bold tabular-nums text-foreground">{t.value}</span>
                  <span className="block text-[11px] text-muted-foreground">{t.hint}</span>
                </span>
                <t.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              </button>
            ))}
          </div>

          {data.summary.reasons.length > 0 && (
            <Card className={cn("shadow-sm", rise)} style={delay(4)}>
              <CardContent className="p-4">
                <p className="mb-2 text-sm font-semibold">What went wrong, last {data.summary.days} days</p>
                <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                  {data.summary.reasons.map((r) => (
                    <li key={r.key} className="flex items-center gap-2 text-xs">
                      <span className="w-36 shrink-0 truncate text-muted-foreground">{r.label}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-destructive/70" style={{ width: `${(r.count / most) * 100}%` }} /></span>
                      <span className="w-6 text-right font-semibold tabular-nums">{r.count}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {shown.length === 0 ? (
            <Card className="shadow-sm"><CardContent className="flex flex-col items-center gap-2 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">{filter === "resolved" ? <Wallet className="h-6 w-6" /> : <MessageSquareHeart className="h-6 w-6" />}</span>
              <p className="font-semibold">{filter === "new" ? "No complaints to answer" : filter === "awaiting_approval" ? "Nothing to approve" : filter === "resolved" ? "No settled complaints yet" : "No feedback yet"}</p>
              <p className="text-sm text-muted-foreground">Customers can rate a website order for 7 days after they receive it.</p>
            </CardContent></Card>
          ) : (
            <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((f, i) => <FeedbackCard key={`${f.id}:${f.status}`} f={f} i={i} canApprove={canApprove} showBranch={isSuperAdmin} money={money} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
