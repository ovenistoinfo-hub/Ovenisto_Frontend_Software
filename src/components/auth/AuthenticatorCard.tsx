import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { authService } from "@/services/auth.service";

/** Profile: move your own authenticator to a new phone. Signs out, and the next sign-in shows a new QR code. */
export function AuthenticatorCard() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await authService.resetTwoFactor(password, code.trim());
      toast.success("Sign in again to set up your new phone");
      await logout();
      navigate("/login");
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not reset the authenticator");
      setCode("");
      setBusy(false);
    }
  };

  return (
    <Card className="shadow-sm motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both">
      <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Authenticator app</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-xs text-muted-foreground">New phone? Enter your password and a code from the old phone, or a backup code. You will be signed out and shown a new QR code.</p>
          <div><label htmlFor="tf-password" className="text-sm font-medium">Current Password</label><Input id="tf-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <div><label htmlFor="tf-code" className="text-sm font-medium">Code</label><Input id="tf-code" autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 digits or a backup code" /></div>
          <Button type="submit" variant="outline" className="motion-safe:active:scale-95" disabled={busy || !password || code.trim().length < 6}>{busy ? "Checking..." : "Set up a new phone"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
