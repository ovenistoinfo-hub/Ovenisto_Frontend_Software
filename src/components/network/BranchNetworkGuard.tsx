import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, LogOut, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { getSocket } from "@/lib/socket";
import { flushQueue } from "@/lib/offlineOrderSync";
import { api, OFF_NETWORK_EVENT } from "@/services/api";
import { networkService } from "@/services/network.service";

const REPORT_EVERY_MS = 4 * 60_000;
const RETRY_EVERY_MS = 15_000;

/**
 * Mounted once in App. On the branch computer it keeps reporting the branch's address, on any page and signed out too.
 * For staff off the branch Wi-Fi it covers the app until they are back; the session and any open cart stay as they are.
 */
export function BranchNetworkGuard() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const [blocked, setBlocked] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const report = () => void networkService.report();
    report();
    // Not useVisiblePolling: the branch computer must report from a hidden tab too.
    const timer = setInterval(report, REPORT_EVERY_MS);
    window.addEventListener("online", report);
    return () => { clearInterval(timer); window.removeEventListener("online", report); };
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      await networkService.report(); // the branch computer itself: its own line may have a new address
      await api.getFresh("/auth/me");
      setBlocked(false);
      getSocket(); // a refused socket does not reconnect by itself
      queryClient.invalidateQueries();
      void flushQueue();
    } catch {
      // Still off the Wi-Fi, or no internet: stay covered.
    } finally {
      setChecking(false);
    }
  }, [queryClient]);

  useEffect(() => {
    const block = () => setBlocked(true);
    window.addEventListener(OFF_NETWORK_EVENT, block);
    return () => window.removeEventListener(OFF_NETWORK_EVENT, block);
  }, []);

  useEffect(() => { if (!user) setBlocked(false); }, [user]);

  const covered = blocked && !!user && !pathname.startsWith("/self-order");
  useEffect(() => {
    if (!covered) return;
    const retry = () => void check();
    retry();
    const timer = setInterval(retry, RETRY_EVERY_MS);
    window.addEventListener("online", retry);
    return () => { clearInterval(timer); window.removeEventListener("online", retry); };
  }, [covered, check]);

  if (!covered) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="off-wifi-title" className="fixed inset-0 z-[200] flex items-center justify-center bg-background p-6 pointer-events-auto motion-safe:animate-in motion-safe:fade-in">
      <div className="w-full max-w-sm text-center motion-safe:animate-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500">
        <span className="relative mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary">
          <span className="absolute inset-0 rounded-full border border-primary/40 motion-safe:animate-ping motion-safe:[animation-duration:2.4s]" />
          <WifiOff className="h-9 w-9" />
        </span>
        <h2 id="off-wifi-title" className="text-xl font-semibold text-foreground">Connect to the restaurant Wi-Fi</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Ovenisto works only inside the branch. Turn off mobile data, join the restaurant Wi-Fi, and this page opens by itself.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">Already on it? Ask an Admin to open Ovenisto on the branch computer.</p>
        <div className="mt-6 flex flex-col gap-2">
          <Button autoFocus onClick={check} disabled={checking} className="h-11 motion-safe:transition-transform motion-safe:active:scale-95">
            {checking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wifi className="mr-2 h-4 w-4" />}
            {checking ? "Checking..." : "Try again"}
          </Button>
          <Button variant="ghost" onClick={logout} className="h-11 motion-safe:transition-transform motion-safe:active:scale-95">
            <LogOut className="mr-2 h-4 w-4" />Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
