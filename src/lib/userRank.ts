// Mirrors the backend's rank rule (modules/users/user.access.ts); the server is what enforces it.
const ROLE_RANK: Record<string, number> = { "Super Admin": 3, Admin: 2, Manager: 1 };
const rank = (role: string) => ROLE_RANK[role] ?? 0;

/** May `actor` create, give or manage `role`? Only roles below their own; a Super Admin, any. */
export const canManageRole = (actor: string, role: string) => actor === "Super Admin" || rank(role) < rank(actor);
