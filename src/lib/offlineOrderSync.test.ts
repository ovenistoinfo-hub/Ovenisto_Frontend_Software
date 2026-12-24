import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, OFF_NETWORK } from "@/services/api";

type Row = { localId: string; status: string; createdAt: number; attemptCount: number; payload: unknown };
const h = vi.hoisted(() => ({ rows: [] as Row[], post: vi.fn() }));
vi.mock("@/lib/db/offlineOrdersDb", () => ({
  offlineDb: {
    pendingOrders: {
      where: () => ({ equals: (s: string) => ({ sortBy: async () => h.rows.filter((r) => r.status === s) }) }),
      update: async (id: string, patch: Partial<Row>) => { Object.assign(h.rows.find((r) => r.localId === id)!, patch); },
    },
  },
}));
vi.mock("@/services/order.service", () => ({ postOrderDirect: h.post }));
vi.mock("@/services/api", async (orig) => ({ ...(await orig<object>()), getAccessToken: () => "t" }));

import { flushQueue } from "./offlineOrderSync";

const row = (localId: string, createdAt: number): Row => ({ localId, status: "pending", createdAt, attemptCount: 0, payload: {} });

describe("flushQueue on a 403", () => {
  beforeEach(() => { h.rows = [row("a", 1), row("b", 2)]; h.post.mockReset(); });

  it("keeps the orders waiting when the till is off the branch Wi-Fi", async () => {
    h.post.mockRejectedValue(new ApiError("Connect to the restaurant Wi-Fi", 403, undefined, OFF_NETWORK));
    await flushQueue();
    expect(h.rows.map((r) => r.status)).toEqual(["pending", "pending"]);
    expect(h.post).toHaveBeenCalledTimes(1);
  });

  it("still marks a genuinely refused order as failed", async () => {
    h.post.mockRejectedValue(new ApiError("Forbidden", 403));
    await flushQueue();
    expect(h.rows.map((r) => r.status)).toEqual(["failed", "failed"]);
  });
});
