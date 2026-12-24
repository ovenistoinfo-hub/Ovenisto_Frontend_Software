/**
 * Labels and rules for approving accounts. Mirrors backend `modules/users/user.approval.ts`;
 * the server re-checks every decision, this only decides what the screen offers.
 */
import type { AccountApproval } from "@/services/user.service";

/** Roles that need no employee record (backend `employeeLinkExemptRoles`). */
const EMPLOYEE_EXEMPT_ROLES = ["Super Admin", "Admin", "Customer Screen"];

/** What the request asks, in one line. */
export function approvalTitle(a: Pick<AccountApproval, "type" | "fromRole" | "newRole">): string {
  if (a.type === "new_account") return `New ${a.newRole ?? ""} account`.replace("  ", " ");
  if (a.type === "role_change") return `Role change: ${a.fromRole ?? "?"} to ${a.newRole ?? "?"}`;
  return "Reactivate suspended account";
}

/** Why Approve is unavailable, or null when Approve is allowed. */
export function approveBlockReason(
  a: Pick<AccountApproval, "type" | "requestedById" | "employeeLinked" | "targetRole" | "newRole">,
  meId: string | undefined,
): string | null {
  if (meId && a.requestedById === meId) return "Nobody can approve their own request";
  const role = a.targetRole ?? a.newRole ?? "";
  if (a.type === "new_account" && !a.employeeLinked && !EMPLOYEE_EXEMPT_ROLES.includes(role)) {
    return "Link an employee record first";
  }
  return null;
}

/** On-screen word and tone for an account status. */
export function accountStatusLabel(status: string): { label: string; tone: "success" | "destructive" | "warning" | "muted" } {
  if (status === "active") return { label: "Active", tone: "success" };
  if (status === "inactive") return { label: "Suspended", tone: "destructive" };
  if (status === "pending") return { label: "Waiting for approval", tone: "warning" };
  if (status === "rejected") return { label: "Rejected", tone: "muted" };
  return { label: status, tone: "muted" };
}

/** Toast after a save that may have become a request. */
export function savedMessage(pending: AccountApproval["type"] | null | undefined, fallback: string): string {
  if (pending === "new_account") return "Account sent for approval";
  if (pending === "role_change") return "Saved. The role change waits for approval";
  if (pending === "reactivate") return "Reactivation sent for approval";
  return fallback;
}
