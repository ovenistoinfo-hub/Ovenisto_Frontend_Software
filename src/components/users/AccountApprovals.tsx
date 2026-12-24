import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertCircle, Check, Clock, RotateCcw, ShieldCheck, User, UserCog, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { userService, type AccountApproval } from "@/services/user.service";
import { approvalTitle, approveBlockReason } from "@/lib/accountApproval";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const TYPE_ICON = { new_account: UserPlus, role_change: UserCog, reactivate: RotateCcw };

/**
 * Account requests (client PDF). Everyone with the Users page sees their branch's requests;
 * a branch Admin or the Super Admin gets Approve / Reject.
 */
export function AccountApprovals({ canDecide, meId }: { canDecide: boolean; meId?: string }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"pending" | "decided">("pending");
  const [rejecting, setRejecting] = useState<AccountApproval | null>(null);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ["account-approvals", view],
    queryFn: () => userService.getApprovals(view),
  });

  const decide = async (a: AccountApproval, decision: "approve" | "reject", why?: string) => {
    setBusyId(a.id);
    try {
      await userService.decideApproval(a.id, decision, why);
      toast.success(decision === "approve" ? `Approved: ${a.targetName}` : `Rejected: ${a.targetName}`);
      queryClient.invalidateQueries({ queryKey: ["account-approvals"] });
      queryClient.invalidateQueries({ queryKey: ["account-activity"] });
      queryClient.invalidateQueries({ queryKey: ["users"] });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not save the decision");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="overflow-hidden motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Approvals</CardTitle>
            <CardDescription>A branch Admin or the Super Admin decides these.</CardDescription>
          </div>
          <Tabs value={view} onValueChange={(v) => setView(v as "pending" | "decided")}>
            <TabsList className="h-9">
              <TabsTrigger value="pending" className="text-xs">Waiting</TabsTrigger>
              <TabsTrigger value="decided" className="text-xs">Decided</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading requests…</p>
        ) : isError ? (
          <p className="text-sm text-destructive py-6 text-center">Couldn't load the requests. Refresh to try again.</p>
        ) : rows.length === 0 ? (
          <div className="py-8 text-center motion-safe:animate-in fade-in duration-500">
            <Clock className="h-8 w-8 mx-auto text-muted-foreground" />
            <p className="text-sm font-medium mt-2">{view === "pending" ? "Nothing is waiting" : "No decided requests yet"}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border md:max-h-[max(16rem,calc(100dvh-30rem))] md:overflow-y-auto">
            {rows.map((a, i) => {
              const blocked = canDecide ? approveBlockReason(a, meId) : null;
              const busy = busyId === a.id;
              const Icon = TYPE_ICON[a.type];
              return (
                <li
                  key={a.id}
                  className="p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3 transition-colors hover:bg-muted/30 motion-safe:animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both"
                  style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                >
                  <span className="h-10 w-10 shrink-0 rounded-xl flex items-center justify-center bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold">{approvalTitle(a)}</p>
                    <p className="text-sm truncate" title={a.targetEmail ?? undefined}>{a.targetName}</p>
                    <p className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1" title="Asked by"><User className="h-3 w-3" />{a.requestedByName}</span>
                      <span className="inline-flex items-center gap-1" title="Asked at"><Clock className="h-3 w-3" />{when(a.createdAt)}</span>
                    </p>
                    {a.status === "pending" && blocked && (
                      <p className="text-xs text-warning mt-1 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{blocked}</p>
                    )}
                    {a.status !== "pending" && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {a.status === "approved" ? "Approved" : "Rejected"} by {a.decidedByName ?? "admin"}
                        {a.decidedAt ? ` · ${when(a.decidedAt)}` : ""}{a.note ? ` · ${a.note}` : ""}
                      </p>
                    )}
                  </div>
                  {a.status === "pending" ? (
                    canDecide ? (
                      <div className="flex gap-2 shrink-0">
                        <Button
                          size="sm" variant="outline"
                          className="gap-1 text-destructive hover:text-destructive motion-safe:active:scale-95 transition-transform"
                          disabled={busy}
                          onClick={() => { setNote(""); setRejecting(a); }}
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </Button>
                        <Button
                          size="sm" className="gap-1 motion-safe:active:scale-95 transition-transform"
                          disabled={busy || !!blocked}
                          title={blocked ?? undefined}
                          onClick={() => decide(a, "approve")}
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </Button>
                      </div>
                    ) : (
                      <Badge variant="secondary" className="bg-warning/15 text-warning border-warning/30 shrink-0">Waiting for approval</Badge>
                    )
                  ) : (
                    <Badge
                      variant="secondary"
                      className={cn("shrink-0", a.status === "approved" ? "bg-success/15 text-success border-success/30" : "bg-muted text-muted-foreground")}
                    >
                      {a.status === "approved" ? "Approved" : "Rejected"}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <AlertDialog open={!!rejecting} onOpenChange={(open) => !open && setRejecting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject: {rejecting ? approvalTitle(rejecting) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              {rejecting?.type === "new_account"
                ? "The account stays closed and its employee record is freed, so a correct account can be requested."
                : "Nothing changes on the account."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Reason (optional)" aria-label="Reason" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => rejecting && decide(rejecting, "reject", note.trim() || undefined)}
            >
              Reject
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
