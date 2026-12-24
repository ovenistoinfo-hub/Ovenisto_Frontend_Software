import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, Copy, KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { ApiError } from "@/services/api";
import { authService, type AuthUser, type TwoFactorChallenge } from "@/services/auth.service";

const rise = "motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both";

const copy = (text: string, done: string) =>
  navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error("Couldn't copy. Write it down instead."));

/** Second sign-in step for Super Admin and Admin: scan the QR once, then a 6-digit code on every sign-in. */
export function TwoFactorStep({ step, onDone, onBack }: {
  step: TwoFactorChallenge;
  onDone: (user: AuthUser) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Set after a first setup: the person stays here until they say the codes are saved, as they are shown only once.
  const [saved, setSaved] = useState(false);
  const [finished, setFinished] = useState<{ user: AuthUser; backupCodes: string[] } | null>(null);
  const setup = step.twoFactor === "setup";

  const submit = async (value: string) => {
    if (busy || value.trim().length < 6) return;
    setBusy(true);
    setError("");
    try {
      const result = await authService.verifyLogin(step.challenge, value.trim());
      if (result.backupCodes) setFinished({ user: result.user, backupCodes: result.backupCodes });
      else onDone(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server. Check the internet and try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (finished) {
    return (
      <div className={`space-y-4 ${rise}`}>
        <div className="text-center">
          <KeyRound className="h-8 w-8 mx-auto text-primary" />
          <h2 className="text-lg font-semibold mt-2">Save your backup codes</h2>
          <p className="text-sm text-muted-foreground mt-1">Each one signs you in once if you lose your phone. They are not shown again.</p>
        </div>
        <ul className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3">
          {finished.backupCodes.map((c) => <li key={c} className="font-mono text-sm text-center py-1">{c}</li>)}
        </ul>
        <Button variant="outline" className="w-full gap-2 motion-safe:active:scale-95" onClick={() => copy(finished.backupCodes.join("\n"), "Backup codes copied")}>
          <Copy className="h-4 w-4" /> Copy codes
        </Button>
        <div className="flex items-center gap-2">
          <Checkbox id="codes-saved" checked={saved} onCheckedChange={(c) => setSaved(!!c)} />
          <label htmlFor="codes-saved" className="text-sm">I have saved these codes</label>
        </div>
        <Button className="w-full gradient-primary text-primary-foreground font-semibold h-11 motion-safe:active:scale-95" disabled={!saved} onClick={() => onDone(finished.user)}>
          Continue
        </Button>
      </div>
    );
  }

  return (
    <form className={`space-y-4 ${rise}`} onSubmit={(e) => { e.preventDefault(); submit(code); }}>
      <div className="text-center">
        <ShieldCheck className="h-8 w-8 mx-auto text-primary" />
        <h2 className="text-lg font-semibold mt-2">{setup ? "Set up your authenticator" : useBackup ? "Enter a backup code" : "Enter your code"}</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {setup
            ? "Install Google Authenticator on your phone, scan this code with it, then enter the 6 digits it shows."
            : useBackup ? "One of the codes you saved when you set up your phone." : "Open the authenticator app on your phone and enter the 6 digits for Ovenisto."}
        </p>
      </div>

      {setup && (
        <div className="space-y-3">
          <div className="mx-auto w-fit rounded-xl bg-white p-3 border motion-safe:transition-transform motion-safe:hover:scale-[1.02]">
            <QRCodeSVG value={step.otpauthUrl!} size={176} title="Authenticator QR code" />
          </div>
          <div className="text-center">
            <p className="text-xs text-muted-foreground">Can't scan? Type this key in the app:</p>
            <button type="button" className="font-mono text-xs break-all hover:text-primary transition-colors min-h-11 px-2" onClick={() => copy(step.secret!, "Key copied")}>
              {step.secret!.match(/.{4}/g)!.join(" ")} <Copy className="inline h-3 w-3 ml-1" aria-label="Copy key" />
            </button>
          </div>
        </div>
      )}

      {useBackup ? (
        <Input autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX" maxLength={20} aria-label="Backup code" className="font-mono text-center h-11" />
      ) : (
        <InputOTP autoFocus maxLength={6} value={code} onChange={setCode} onComplete={submit} disabled={busy} inputMode="numeric" pattern="^\d+$" autoComplete="one-time-code" aria-label="6-digit code" containerClassName="justify-center">
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="h-12 w-11 text-lg tabular-nums" />)}
          </InputOTPGroup>
        </InputOTP>
      )}

      {error && <p role="alert" className="text-sm text-destructive text-center">{error}</p>}

      <Button type="submit" className="w-full gradient-primary text-primary-foreground font-semibold h-11 motion-safe:active:scale-95" disabled={busy || code.trim().length < 6}>
        {busy ? "Checking..." : "Verify"}
      </Button>
      <div className="flex items-center justify-between">
        <button type="button" className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 min-h-11" onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>
        {!setup && (
          <button type="button" className="text-sm text-primary hover:underline min-h-11" onClick={() => { setUseBackup(!useBackup); setCode(""); setError(""); }}>
            {useBackup ? "Use the app instead" : "Lost your phone?"}
          </button>
        )}
      </div>
    </form>
  );
}
