import { describe, expect, it } from "vitest";
import { accountStatusLabel, approvalTitle, approveBlockReason, savedMessage } from "../accountApproval";

const base = { type: "new_account" as const, requestedById: "admin", employeeLinked: true, targetRole: "Waiter", newRole: "Waiter" };

describe("approveBlockReason", () => {
  it("allows the owner to approve a linked account", () => {
    expect(approveBlockReason(base, "owner")).toBeNull();
  });
  it("blocks approving your own request", () => {
    expect(approveBlockReason(base, "admin")).toMatch(/own request/);
  });
  it("blocks a new account with no employee record, except exempt roles", () => {
    expect(approveBlockReason({ ...base, employeeLinked: false }, "owner")).toMatch(/employee/);
    expect(approveBlockReason({ ...base, employeeLinked: false, targetRole: "Customer Screen" }, "owner")).toBeNull();
  });
  it("needs no employee record for a role change or reactivation", () => {
    expect(approveBlockReason({ ...base, type: "reactivate", employeeLinked: false }, "owner")).toBeNull();
  });
});

describe("labels", () => {
  it("names each request", () => {
    expect(approvalTitle({ type: "new_account", fromRole: null, newRole: "Waiter" })).toBe("New Waiter account");
    expect(approvalTitle({ type: "role_change", fromRole: "Waiter", newRole: "Cashier" })).toBe("Role change: Waiter to Cashier");
    expect(approvalTitle({ type: "reactivate", fromRole: null, newRole: null })).toBe("Reactivate suspended account");
  });
  it("words every account status", () => {
    expect(accountStatusLabel("pending")).toEqual({ label: "Waiting for approval", tone: "warning" });
    expect(accountStatusLabel("inactive").label).toBe("Suspended");
    expect(accountStatusLabel("rejected").label).toBe("Rejected");
  });
  it("tells staff when a save waits for approval", () => {
    expect(savedMessage(null, "User updated")).toBe("User updated");
    expect(savedMessage("role_change", "x")).toMatch(/approval/);
  });
});
