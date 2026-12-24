import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Flame, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/contexts/AuthContext";
import { TwoFactorStep } from "@/components/auth/TwoFactorStep";
import { FirstPasswordStep, ForgotPassword } from "@/components/auth/PasswordSteps";
import type { AuthUser, PasswordStep, SignInResult, TwoFactorChallenge } from "@/services/auth.service";
import { toast } from "sonner";
import { homeRoute } from "@/lib/homeRoute";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgot, setForgot] = useState(false);
  const [passwordStep, setPasswordStep] = useState<PasswordStep | null>(null);
  const [codeStep, setCodeStep] = useState<TwoFactorChallenge | null>(null);
  const { login, finishLogin } = useAuth();
  const navigate = useNavigate();

  // Warm up the Neon DB while the user is typing credentials, so it's already
  // awake by the time we POST /auth/login (hides the ~3-10s scale-to-zero cold-start).
  // Fire-and-forget; /health/db lives at the server root, not under /api.
  useEffect(() => {
    const apiBase = import.meta.env.VITE_API_URL || "http://localhost:3001/api";
    const root = apiBase.replace(/\/api\/?$/, "");
    fetch(`${root}/health/db`).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) { toast.error("Email and password are required"); return; }
    localStorage.setItem("ovenisto_remember", remember ? "true" : "false");
    setLoading(true);
    const result = await login(email, password);
    setLoading(false);
    if (!result) welcome();
    else if (typeof result === "string") toast.error(result);
    else nextStep(result);
  };

  const nextStep = (result: SignInResult) => {
    setPassword("");
    setPasswordStep("passwordStep" in result ? result : null);
    if ("twoFactor" in result) setCodeStep(result);
    else if (!("passwordStep" in result)) { finishLogin(result); welcome(); }
  };

  const welcome = () => {
    toast.success("Welcome back!");
    // Read the stored user to get their role for navigation
    const stored = localStorage.getItem("ovenisto_user");
    const userData = stored ? JSON.parse(stored) : null;
    navigate(homeRoute(userData?.role, userData?.offNetwork));
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden">
      <div className="absolute inset-0 opacity-5" style={{ backgroundImage: "radial-gradient(circle at 25% 25%, hsl(var(--primary)) 0%, transparent 50%), radial-gradient(circle at 75% 75%, hsl(var(--accent)) 0%, transparent 50%)" }} />
      <Card className="w-full max-w-md mx-4 shadow-lg border-border relative z-10 animate-login-card">
        <CardContent className="p-8">
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-2 mb-3">
              <Flame className="h-10 w-10 text-primary" />
              <span className="text-3xl font-bold text-primary">Ovenisto</span>
            </div>
            <p className="text-muted-foreground text-sm">Restaurant Management System</p>
          </div>
          {forgot ? (
            <ForgotPassword email={email} onBack={(used) => { setEmail(used); setForgot(false); }} />
          ) : passwordStep ? (
            <FirstPasswordStep challenge={passwordStep.challenge} onDone={nextStep} onBack={() => setPasswordStep(null)} />
          ) : codeStep ? (
            <TwoFactorStep step={codeStep} onBack={() => setCodeStep(null)} onDone={(user: AuthUser) => { finishLogin(user); welcome(); }} />
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Email</label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email" required />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Password</label>
              <div className="relative">
                <Input type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" required />
                <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Checkbox id="remember" checked={remember} onCheckedChange={(c) => setRemember(!!c)} />
                <label htmlFor="remember" className="text-sm text-muted-foreground">Remember me</label>
              </div>
              <button type="button" className="text-sm text-primary hover:underline" onClick={() => setForgot(true)}>Forgot password?</button>
            </div>
            <Button type="submit" className="w-full gradient-primary text-primary-foreground font-semibold h-11" disabled={loading}>
              {loading ? "Signing in..." : "Sign In"}
            </Button>
          </form>
          )}
          <p className="text-center text-[10px] text-muted-foreground mt-8">Version 8.0</p>
        </CardContent>
      </Card>
    </div>
  );
};

export default Login;
