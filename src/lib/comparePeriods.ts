import { endOfMonth, format, startOfMonth, subDays, subMonths } from "date-fns";

export type ComparePreset = "today" | "last-7-days" | "month-so-far" | "last-full-month";
export interface DateRange { from: string; to: string }

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** Month so far is set against the same days of last month: 22 days against a full month would always look like a fall. */
export function comparisonRanges(preset: ComparePreset, now: Date): { current: DateRange; previous: DateRange } {
  if (preset === "today") {
    // The same weekday: a Friday against a Thursday would always look good.
    const day = ymd(now), before = ymd(subDays(now, 7));
    return { current: { from: day, to: day }, previous: { from: before, to: before } };
  }
  if (preset === "last-7-days") {
    return { current: { from: ymd(subDays(now, 6)), to: ymd(now) }, previous: { from: ymd(subDays(now, 13)), to: ymd(subDays(now, 7)) } };
  }
  if (preset === "last-full-month") {
    const last = subMonths(now, 1);
    const before = subMonths(now, 2);
    return {
      current: { from: ymd(startOfMonth(last)), to: ymd(endOfMonth(last)) },
      previous: { from: ymd(startOfMonth(before)), to: ymd(endOfMonth(before)) },
    };
  }
  // subMonths stops at the month's last day, so 31 March is set against 28 February.
  const sameDay = subMonths(now, 1);
  return {
    current: { from: ymd(startOfMonth(now)), to: ymd(now) },
    previous: { from: ymd(startOfMonth(sameDay)), to: ymd(sameDay) },
  };
}

/** Percentage change; null when there was nothing before to measure against. */
export function changePct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}
