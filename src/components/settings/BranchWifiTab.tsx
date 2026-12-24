import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, MonitorCheck, ShieldCheck, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Field, Section, ToggleRow } from "@/components/settings/SettingsParts";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { networkService, type BranchNetwork } from "@/services/network.service";
import { outletService } from "@/services/outlet.service";

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500";
const FRESH_MS = 15 * 60_000; // same limit as the backend (network.rules.ts)
const seen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Never";

/** Settings → Branch Wi-Fi. Admin: own branch. Super Admin: picks one. */
export function BranchWifiTab() {
  const { user } = useAuth();
  const isSuper = user?.role === "Super Admin";
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("Counter computer");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: outlets } = useQuery({ queryKey: ["outlets", "branch-wifi"], queryFn: () => outletService.getOutlets(), enabled: isSuper });
  useEffect(() => { if (isSuper && !picked && outlets?.length) setPicked(outlets[0].id); }, [isSuper, picked, outlets]);

  const branch = isSuper ? picked : undefined;
  const key = ["branch-network", branch ?? user?.outletId];
  const { data, isError } = useQuery({
    queryKey: key,
    queryFn: () => networkService.get(branch),
    enabled: !isSuper || !!picked,
    staleTime: 0,
  });

  const save = async (work: () => Promise<BranchNetwork>, done: string) => {
    setSaving(true);
    try {
      queryClient.setQueryData(key, await work());
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const picker = isSuper && (
    <Field id="bw-branch" label="Branch">
      <Select value={picked} onValueChange={setPicked}>
        <SelectTrigger id="bw-branch" className="sm:max-w-sm"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
        <SelectContent>{outlets?.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );

  if (isError) {
    return (
      <div className="space-y-4">
        {picker}
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Couldn't load the Wi-Fi rule</AlertTitle>
          <AlertDescription>Reload the page to try again.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!data) return <div className="space-y-4">{picker}<Skeleton className="h-64 w-full rounded-xl" /></div>;

  const isThisComputer = networkService.deviceOutletId() === data.outletId;
  const fresh = !!data.lastSeenAt && Date.now() - new Date(data.lastSeenAt).getTime() < FRESH_MS;
  const onBranchNet = !!data.address && data.address === data.yourAddress;

  return (
    <div className="space-y-6">
      {picker}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Section
          icon={MonitorCheck}
          title="1. Branch computer"
          description="One computer that stays in the restaurant. It tells Ovenisto which internet connection is the branch's, even when that changes."
          className={cn(rise, "transition-shadow hover:shadow-md")}
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">Computer</dt>
              <dd className="font-medium">{data.deviceName ?? "Not chosen yet"}{isThisComputer && " (this one)"}</dd>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">Last report</dt>
              <dd className={cn("font-medium", data.deviceName && !fresh && "text-destructive")}>{seen(data.lastSeenAt)}</dd>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">Branch internet address</dt>
              <dd className="break-all font-medium tabular-nums">{data.address ?? "Not known yet"}</dd>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">Your address now</dt>
              <dd className={cn("break-all font-medium tabular-nums", onBranchNet && "text-success")}>
                {data.yourAddress ?? "Unknown"}{onBranchNet && " (same as the branch)"}
              </dd>
            </div>
          </dl>
          {!isThisComputer && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field id="bw-name" label="Name for this computer">
                  <Input id="bw-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
              </div>
              <Button variant="outline" disabled={saving || !name.trim()} onClick={() => setConfirming(true)} className="motion-safe:transition-transform motion-safe:active:scale-95">
                Use this computer
              </Button>
            </div>
          )}
        </Section>

        <Section
          icon={ShieldCheck}
          title="2. Staff access"
          description="Applies to sign-in and to staff who are already signed in."
          className={cn(rise, "motion-safe:delay-100 transition-shadow hover:shadow-md")}
        >
          <ToggleRow
            id="bw-enabled"
            label="Only on the branch Wi-Fi"
            hint={data.enabled ? "Outside the branch, staff can only see their schedule and ask for leave." : "Off: staff can use everything from anywhere."}
            checked={data.enabled}
            disabled={saving || (!data.enabled && !fresh)}
            onChange={(v) => save(() => networkService.setEnabled(v, branch), v ? "Staff can now work only on the branch Wi-Fi" : "Staff can now work from anywhere")}
          />
          {!data.enabled && !fresh && (
            <p className="text-xs text-muted-foreground">
              {data.deviceName ? "Open Ovenisto on the branch computer first. It has not reported in the last 15 minutes." : "Choose the branch computer first."}
            </p>
          )}
          <ul className="space-y-2 text-sm text-muted-foreground">
            {[
              "Super Admin, Admins and riders can always use everything.",
              "To work, phones must use the restaurant Wi-Fi, not mobile data.",
              "If the branch computer breaks, an Admin can choose another one here or switch this off.",
            ].map((t) => (
              <li key={t} className="flex gap-2"><Wifi className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>
            ))}
          </ul>
          {saving && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving...</p>}
        </Section>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Is this computer in the restaurant?</AlertDialogTitle>
            <AlertDialogDescription>
              Its internet connection becomes the branch's. Do this only on a computer that stays in the restaurant and uses the
              restaurant's internet. If it is taken home, staff could sign in from there.
              {data.deviceName && ` It replaces "${data.deviceName}".`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => save(() => networkService.useThisComputer(name.trim(), branch), "This is now the branch computer")}>
              Yes, use this computer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
