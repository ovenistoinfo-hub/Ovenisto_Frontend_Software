import { useId, useState } from "react";
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { PASSWORD_MIN, passwordProblem } from "@/lib/password";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api";
import { authService, type SignInResult } from "@/services/auth.service";

const rise = "motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both";
const press = "motion-safe:transition-transform motion-safe:active:scale-95";
const reason = (err: unknown) => (err instanceof ApiError ? err.message : "Couldn't reach the server. Check the internet and try again.");

function NewPasswordFields({ password, again, onPassword, onAgain }: {
  password: string; again: string; onPassword: (v: string) => void; onAgain: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const id = useId();
  const rules = [
    { text: `At least ${PASSWORD_MIN} characters`, ok: password.length >= PASSWORD_MIN },
    { text: "Both passwords match", ok: password !== "" && password === again },
  ];
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${id}-new`} className="mb-1.5 block text-sm font-medium">New password</label>
        <div className="relative">
          <Input id={`${id}-new`} type={show ? "text" : "password"} value={password} onChange={(e) => onPassword(e.target.value)} maxLength={72} autoComplete="new-password" className="pr-11" />
          <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} className="absolute right-0 top-0 flex h-full w-11 items-center justify-center text-muted-foreground hover:text-foreground">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-again`} className="mb-1.5 block text-sm font-medium">New password again</label>
        <Input id={`${id}-again`} type={show ? "text" : "password"} value={again} onChange={(e) => onAgain(e.target.value)} maxLength={72} autoComplete="new-password" />
      </div>
      <ul className="space-y-1">
        {rules.map((r) => (
          <li key={r.text} className={cn("flex items-center gap-2 text-xs transition-colors", r.ok ? "text-success" : "text-muted-foreground")}>
            <Check className={cn("h-3.5 w-3.5 motion-safe:transition-transform", r.ok ? "scale-100" : "scale-75 opacity-50")} />{r.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

const Heading = ({ icon: Icon, title, text }: { icon: typeof KeyRound; title: string; text: string }) => (
  <div className="text-center">
    <Icon className="mx-auto h-8 w-8 text-primary" />
    <h2 className="mt-2 text-lg font-semibold">{title}</h2>
    <p className="mt-1 text-sm text-muted-foreground">{text}</p>
  </div>
);
const Back = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={onClick}>
    <ArrowLeft className="h-3.5 w-3.5" /> {children}
  </button>
);
const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="text-center text-sm text-destructive">{text}</p> : null);

/** First sign-in with the password an Admin gave: the person chooses their own before anything opens. */
export function FirstPasswordStep({ challenge, onDone, onBack }: { challenge: string; onDone: (result: SignInResult) => void; onBack: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || passwordProblem(password, again)) return;
    setBusy(true);
    setError("");
    try {
      onDone(await authService.setFirstPassword(challenge, password));
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={`space-y-5 ${rise}`}>
      <Heading icon={KeyRound} title="Choose your own password" text="The one you used was temporary. From now on you sign in with the one you choose here." />
      <NewPasswordFields password={password} again={again} onPassword={setPassword} onAgain={setAgain} />
      <Problem text={error} />
      <Button type="submit" className={`h-11 w-full gradient-primary font-semibold text-primary-foreground ${press}`} disabled={busy || !!passwordProblem(password, again)}>
        {busy ? "Saving..." : "Save and continue"}
      </Button>
      <Back onClick={onBack}>Back</Back>
    </form>
  );
}

/** Forgotten password: the email, then the code it received and a new password. */
export function ForgotPassword({ email: typed, onBack }: { email: string; onBack: (email: string) => void }) {
  const [email, setEmail] = useState(typed);
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      setError(reason(err));
    } finally {
      setBusy(false);
    }
  };
  const send = () => run(async () => {
    setChallenge(await authService.forgotPassword(email.trim()));
    setCode("");
  });

  if (!challenge) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className={`space-y-5 ${rise}`}>
        <Heading icon={KeyRound} title="Forgot your password?" text="Enter the email of your account. We send a 6-digit code to it." />
        <Input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email" aria-label="Email" autoComplete="email" />
        <Problem text={error} />
        <Button type="submit" className={`h-11 w-full gradient-primary font-semibold text-primary-foreground ${press}`} disabled={busy || !email.trim()}>
          {busy ? "Sending..." : "Send code"}
        </Button>
        <Back onClick={() => onBack(email)}>Back to sign in</Back>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length < 6 || passwordProblem(password, again)) return;
        void run(async () => {
          await authService.resetForgotten(challenge, code, password);
          toast.success("Password changed. Sign in with the new one.");
          onBack(email.trim());
        });
      }}
      className={`space-y-5 ${rise}`}
    >
      <Heading icon={MailCheck} title="Check your email" text={`If ${email.trim()} has an account, a code is on its way. It works for 10 minutes. Look in spam too.`} />
      <InputOTP autoFocus maxLength={6} value={code} onChange={setCode} inputMode="numeric" pattern="^\d+$" autoComplete="one-time-code" aria-label="6-digit code" containerClassName="justify-center">
        <InputOTPGroup>
          {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="h-12 w-11 text-lg tabular-nums" />)}
        </InputOTPGroup>
      </InputOTP>
      <NewPasswordFields password={password} again={again} onPassword={setPassword} onAgain={setAgain} />
      <Problem text={error} />
      <Button type="submit" className={`h-11 w-full gradient-primary font-semibold text-primary-foreground ${press}`} disabled={busy || code.length < 6 || !!passwordProblem(password, again)}>
        {busy ? "Saving..." : "Change password"}
      </Button>
      <div className="flex items-center justify-between">
        <Back onClick={() => onBack(email)}>Back to sign in</Back>
        <button type="button" className="min-h-11 text-sm text-primary hover:underline disabled:opacity-50" disabled={busy} onClick={() => void send()}>Send again</button>
      </div>
    </form>
  );
}
