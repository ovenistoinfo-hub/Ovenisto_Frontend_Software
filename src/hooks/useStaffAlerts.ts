import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { hasAlerts } from "@/lib/alerts";
import { alertService } from "@/services/alert.service";

/** The alerts themselves, no polling: AlertsWatcher (mounted once, on every page) keeps them fresh. */
export function useStaffAlerts() {
  const { user } = useAuth();
  const enabled = hasAlerts(user?.role);
  const query = useQuery({
    queryKey: ["staff-alerts", user?.id],
    queryFn: alertService.getAlerts,
    enabled,
    staleTime: 120_000,
  });
  return { ...query, enabled, userId: user?.id };
}
