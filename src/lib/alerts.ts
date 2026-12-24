import type { StaffAlert } from "@/services/alert.service";

/** Roles that get alerts, as in the backend's ROLE_ALERTS (modules/alerts/alert.rules.ts). Others see no bell. */
const ALERT_ROLES = ["Super Admin", "Admin", "Manager", "Store Manager", "Kitchen Manager", "Delivery Manager"];
export const hasAlerts = (role: string | undefined) => !!role && ALERT_ROLES.includes(role);

const allKeys = (alerts: StaffAlert[]) => alerts.flatMap((a) => a.keys);

/** Alerts with something behind them that is not in `known`. */
export function newAlerts(alerts: StaffAlert[], known: ReadonlySet<string>): StaffAlert[] {
  return alerts.filter((a) => a.keys.some((k) => !known.has(k)));
}

/** Forgets what is over, so an ingredient that was refilled and runs low again counts as new. */
export function keepCurrent(seen: ReadonlySet<string>, alerts: StaffAlert[]): Set<string> {
  return new Set(allKeys(alerts).filter((k) => seen.has(k)));
}

export const keysOf = (alerts: StaffAlert[]) => new Set(allKeys(alerts));
