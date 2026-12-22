/** Turns the activity log into what the Activity tab shows: days (Pakistan time), with repeats folded into one row. */
import type { ActivityEntry } from "@/services/user.service";

export type ActivityRow = ActivityEntry & { count: number };
export interface ActivityDay { key: string; label: string; rows: ActivityRow[] }

const PKT = "Asia/Karachi";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: PKT });

export const activityTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: PKT, hour: "2-digit", minute: "2-digit" });

/** Rows arrive newest first; the newest of a run of identical entries is the one kept. */
export function groupActivity(entries: ActivityEntry[], now = new Date()): ActivityDay[] {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  const days: ActivityDay[] = [];
  for (const e of entries) {
    const at = new Date(e.createdAt);
    const key = dayKey(at);
    let day = days[days.length - 1];
    if (day?.key !== key) {
      const label = key === today ? "Today" : key === yesterday ? "Yesterday"
        : at.toLocaleDateString("en-GB", { timeZone: PKT, weekday: "short", day: "numeric", month: "short", year: "numeric" });
      day = { key, label, rows: [] };
      days.push(day);
    }
    const last = day.rows[day.rows.length - 1];
    const same = last && last.action === e.action && last.actorName === e.actorName
      && last.targetUserId === e.targetUserId && last.summary === e.summary;
    if (same) last.count++;
    else day.rows.push({ ...e, count: 1 });
  }
  return days;
}
