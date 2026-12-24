import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useModuleEvents } from "@/hooks/use-module-events";
import { useStaffAlerts } from "@/hooks/useStaffAlerts";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { playAlertBeep } from "@/lib/alertBeep";
import { keysOf, newAlerts } from "@/lib/alerts";
import { alertLink } from "./alertMeta";

// No order events: they fire for every order of every branch. Late orders come with the poll.
const EVENTS = [
  "cancellationRequest:created", "cancellationRequest:updated", "purchaseRequest:created", "purchaseRequest:updated",
  "demand:created", "demand:updated", "reservation:created", "reservation:updated", "cashSettlement:created", "delivery:status_updated",
];

/** Keeps the alerts fresh and announces new ones with a sound, on every page. Mounted once, in App.tsx. */
export function AlertsWatcher() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const { data, refetch, enabled, userId } = useStaffAlerts();
  const known = useRef<{ userId?: string; keys: Set<string> } | null>(null);

  useVisiblePolling(refetch, 120_000, enabled);
  useModuleEvents(EVENTS, () => { if (enabled) refetch(); });

  useEffect(() => {
    if (!enabled) { known.current = null; return; }
    if (!data) return;
    const before = known.current;
    known.current = { userId, keys: keysOf(data) };
    // What was already there when the app opened shows on the bell; only news makes a sound.
    if (!before || before.userId !== userId) return;
    // WebsiteReservationsWatcher already announces a new booking.
    const fresh = newAlerts(data, before.keys).filter((a) => a.kind !== "booking");
    if (fresh.length === 0) return;
    playAlertBeep();
    if (fresh.length > 1) {
      toast.warning(`${fresh.length} new alerts`, { description: fresh.slice(0, 3).map((a) => a.title).join(" · "), duration: 10_000 });
      return;
    }
    const url = alertLink(fresh[0].kind, hasPermission);
    toast.warning(fresh[0].title, {
      description: fresh[0].detail, duration: 10_000,
      action: url ? { label: "View", onClick: () => navigate(url) } : undefined,
    });
  }, [data, enabled, userId, hasPermission, navigate]);

  return null;
}
