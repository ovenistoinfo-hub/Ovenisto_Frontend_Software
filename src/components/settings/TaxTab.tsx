import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, KeyRound, Landmark, Loader2, RefreshCw, Send } from "lucide-react";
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
import { Field, Section } from "@/components/settings/SettingsParts";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { outletService } from "@/services/outlet.service";
import { taxService, type TaxMode } from "@/services/tax.service";

const rise = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-500 transition-shadow hover:shadow-md";
const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);
const MODES: { value: TaxMode; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: "Nothing is sent." },
  { value: "test", label: "Test", hint: "Bills go to PRA's test system. The bill says TEST." },
  { value: "live", label: "Live", hint: "Every paid bill goes to PRA." },
];

/** Settings → Tax. Admin: own branch. Super Admin: picks one. */
export function TaxTab() {
  const { user } = useAuth();
  const isSuper = user?.role === "Super Admin";
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState("");
  const [form, setForm] = useState<{ mode: TaxMode; posId: string; token: string; pctCode: string }>({ mode: "off", posId: "", token: "", pctCode: "" });
  const [busy, setBusy] = useState<"save" | "test" | "resend" | null>(null);
  const [confirming, setConfirming] = useState(false);

  const { data: outlets } = useQuery({ queryKey: ["outlets", "branch-tax"], queryFn: () => outletService.getOutlets(), enabled: isSuper });
  useEffect(() => { if (isSuper && !picked && outlets?.length) setPicked(outlets[0].id); }, [isSuper, picked, outlets]);

  const branch = isSuper ? picked : undefined;
  const key = ["tax-setup", branch ?? user?.outletId];
  const { data, isError } = useQuery({ queryKey: key, queryFn: () => taxService.get(branch), enabled: !isSuper || !!picked, staleTime: 0, refetchOnWindowFocus: false });
  // Only when the saved setup changes, so a refreshed count never wipes what is being typed.
  useEffect(() => {
    if (data) setForm({ mode: data.mode, posId: data.posId, token: "", pctCode: data.pctCode });
  }, [branch, data?.mode, data?.posId, data?.pctCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (what: "save" | "test" | "resend", work: () => Promise<void>) => {
    setBusy(what);
    try { await work(); } catch (err) { toast.error(err instanceof Error ? err.message : "That didn't work. Try again."); } finally { setBusy(null); }
  };
  const save = () => run("save", async () => {
    const saved = await taxService.save({ mode: form.mode, posId: form.posId, pctCode: form.pctCode, ...(form.token.trim() ? { token: form.token.trim() } : {}) }, branch);
    queryClient.setQueryData(key, saved);
    setForm((f) => ({ ...f, token: "" }));
    toast.success({ off: "Saved. Bills are not sent.", test: "Saved in test mode", live: "Saved. Paid bills now go to PRA." }[saved.mode]);
  });

  const picker = isSuper && (
    <Field id="tx-branch" label="Branch">
      <Select value={picked} onValueChange={setPicked}>
        <SelectTrigger id="tx-branch" className="sm:max-w-sm"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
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
          <AlertTitle>Couldn't load the tax connection</AlertTitle>
          <AlertDescription>Reload the page to try again.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!data) return <div className="space-y-4">{picker}<Skeleton className="h-64 w-full rounded-xl" /></div>;

  const changed = form.mode !== data.mode || form.posId !== data.posId || form.pctCode !== data.pctCode || !!form.token.trim();
  const newToken = !data.hasToken || (data.mode !== "off" && form.mode !== "off" && form.mode !== data.mode);
  const missing = form.mode !== "off" && (!form.posId ? "Enter the POS ID." : newToken && !form.token.trim() ? `Enter the ${form.mode} token.` : null);
  const problem = missing ?? (form.pctCode.length !== 8 ? "The service code has 8 digits." : null);
  const left = data.waiting + data.rejected;

  return (
    <div className="space-y-6">
      {picker}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Section icon={Landmark} title="1. Connection" description="Each branch registers with the tax authority of its own area. Punjab is ready; other areas are added when a branch opens there." className={rise}>
          <div role="radiogroup" aria-label="Connection" className="grid gap-2 sm:grid-cols-3">
            {MODES.map((m) => (
              <button key={m.value} type="button" role="radio" aria-checked={form.mode === m.value} onClick={() => setForm((f) => ({ ...f, mode: m.value }))}
                className={cn("rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-transform motion-safe:active:scale-95",
                  form.mode === m.value ? "border-primary bg-primary/10" : "border-border/60 bg-muted/20 hover:border-primary/40")}>
                <span className="block text-sm font-semibold">{m.label}</span>
                <span className="block text-[11px] text-muted-foreground">{m.hint}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="tx-authority" label="Tax authority">
              <Input id="tx-authority" value="PRA (Punjab)" disabled />
            </Field>
            <Field id="tx-pos" label="POS ID" hint="From the PRA portal, POS Client Registration.">
              <Input id="tx-pos" inputMode="numeric" value={form.posId} onChange={(e) => setForm((f) => ({ ...f, posId: digits(e.target.value, 15) }))} />
            </Field>
            <Field id="tx-token" label={data.hasToken ? "New token" : "Token"} hint={data.hasToken ? "A token is saved. Leave empty to keep it." : "Shown beside the POS ID on the PRA portal."}>
              <Input id="tx-token" type="password" autoComplete="new-password" maxLength={500} value={form.token} onChange={(e) => setForm((f) => ({ ...f, token: e.target.value }))} />
            </Field>
            <Field id="tx-pct" label="Service code" hint="98012000 is restaurants. Change it only if your accountant says so.">
              <Input id="tx-pct" inputMode="numeric" value={form.pctCode} onChange={(e) => setForm((f) => ({ ...f, pctCode: digits(e.target.value, 8) }))} />
            </Field>
          </div>
          {changed && problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!changed || !!problem || !!busy} onClick={() => (form.mode !== data.mode && (form.mode === "live" || data.mode === "live") ? setConfirming(true) : save())} className="motion-safe:transition-transform motion-safe:active:scale-95">
              {busy === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
            </Button>
            {data.mode === "test" && (
              <Button variant="outline" disabled={changed || !!busy} className="motion-safe:transition-transform motion-safe:active:scale-95"
                onClick={() => run("test", async () => { const r = await taxService.test(branch); toast.success(`It works. PRA answered with number ${r.fiscalNumber}`); })}>
                {busy === "test" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Send a test bill
              </Button>
            )}
          </div>
        </Section>

        <Section icon={Send} title="2. Bills" description={data.mode === "test" ? "Sent to the test system." : "Sent to PRA."} className={cn(rise, "motion-safe:delay-100")}>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            {[["Sent", data.sent, ""], ["Waiting", data.waiting, data.waiting ? "text-warning" : ""], ["Refused", data.rejected, data.rejected ? "text-destructive" : ""]].map(([label, n, tone]) => (
              <div key={label} className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className={cn("text-lg font-semibold tabular-nums", tone)}>{n}</dd>
              </div>
            ))}
          </dl>
          {data.lastProblem && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Bill {data.lastProblem.usin}</AlertTitle>
              <AlertDescription>{data.lastProblem.error}</AlertDescription>
            </Alert>
          )}
          {left > 0 && data.mode !== "off" && (
            <Button variant="outline" disabled={!!busy} className="motion-safe:transition-transform motion-safe:active:scale-95"
              onClick={() => run("resend", async () => { const d = await taxService.resend(branch); queryClient.setQueryData(key, d); const n = d.waiting + d.rejected; if (n) toast.error(`${n} still not accepted`); else toast.success("All bills are sent"); })}>
              <RefreshCw className={cn("mr-2 h-4 w-4", busy === "resend" && "animate-spin")} />Send again
            </Button>
          )}
          <ul className="space-y-2 text-sm text-muted-foreground">
            {[
              "A bill is sent when it is paid. Its PRA number and QR code are printed on the customer bill.",
              "Without internet the bill waits here and goes with the next order.",
              "A changed or cancelled bill is corrected at PRA by itself.",
            ].map((t) => <li key={t} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>)}
            <li className="flex gap-2"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />The token is kept locked and is never shown again.</li>
          </ul>
        </Section>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{form.mode === "live" ? "Send real bills to PRA?" : "Stop sending bills to PRA?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {form.mode === "live"
                ? "From now on every paid bill of this branch is reported and counts for your tax. A reported bill can't be deleted, only cancelled."
                : "Bills made while this is off are not reported until it is live again; then they are sent. The change is written in the activity log."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={save}>{form.mode === "live" ? "Yes, go live" : "Yes, stop"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
