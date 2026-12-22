import { describe, expect, it } from "vitest";
import { activityTime, groupActivity } from "../accountActivity";
import type { ActivityEntry } from "@/services/user.service";

const entry = (createdAt: string, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: createdAt, outletId: "o1", actorName: "Ali", action: "login", targetUserId: "u1", targetName: "Ali", summary: "Signed in", createdAt, ...extra,
});
const now = new Date("2026-12-22T09:00:00Z");

describe("groupActivity", () => {
  it("splits days at Pakistan midnight, not UTC", () => {
    const days = groupActivity([entry("2026-12-21T19:30:00Z"), entry("2026-12-21T18:30:00Z"), entry("2026-12-19T09:00:00Z")], now);
    expect(days.map((d) => d.label)).toEqual(["Today", "Yesterday", expect.stringContaining("19 Dec")]);
    expect(activityTime("2026-12-21T19:30:00Z")).toBe("00:30");
  });

  it("folds identical entries in a row, keeping the newest", () => {
    const [day] = groupActivity([
      entry("2026-12-22T08:00:00Z"), entry("2026-12-22T07:00:00Z"),
      entry("2026-12-22T06:00:00Z", { actorName: "Sara", targetUserId: "u2" }), entry("2026-12-22T05:00:00Z"),
    ], now);
    expect(day.rows.map((r) => [r.actorName, r.count])).toEqual([["Ali", 2], ["Sara", 1], ["Ali", 1]]);
    expect(day.rows[0].createdAt).toBe("2026-12-22T08:00:00Z");
  });
});
