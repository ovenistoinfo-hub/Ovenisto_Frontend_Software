/** 45 → "45m", 190 → "3h 10m", 60934 → "42d". For delays, which can be weeks on an old order. */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.floor(total));
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.floor(m / (24 * 60))}d`;
}
