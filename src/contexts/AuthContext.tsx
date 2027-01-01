import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { authService, type TwoFactorChallenge, type AuthUser, type PasswordStep } from "@/services/auth.service";
import { getAccessToken, clearTokens, ApiError } from "@/services/api";
import { getSocket, resetSocket } from "@/lib/socket";

// Role-based permissions mapping.
//
// "warehouses"          → the /warehouses Branch-Stock page.
// "warehouse-dashboard" → the /warehouse-dashboard Warehouse Management page. Deliberately
//   a SEPARATE key so Kitchen Manager can have the dashboard (kitchen warehouses only,
//   enforced server-side) WITHOUT also gaining the Branch-Stock page.
// "dashboard"           → every section but one needs "reports" too: a role without "reports" gets an empty page.
// "tax-authority"       → Settings → Tax. Like branch-network: only "*" has it.
// "branch-network"      → Settings → Branch Wi-Fi. In no role's list on purpose: only "*" (Super Admin, Admin) has it.
export const rolePermissions: Record<string, string[]> = {
  "Super Admin": ["*"],
  "Admin": ["*"],
  "Manager": [
    "dashboard", "pos", "kitchens", "waiter", "order-status",
    "customer-display", "outlets", "items", "production", "stock", "warehouses",
    "warehouse-dashboard",
    "sales", "customers", "reservations", "purchases", "purchase-requests", "suppliers", "supplier-dues",
    "expenses", "transfers", "demands", "attendance", "employees", "users", "reports", "sms",
    "settings", "my-portal", "cancellation-requests", "table-layout", "cash-hub", "website-orders", "crm",
    "delivery", "deals",
  ],
  "Floor Manager": [
    "waiter", "order-status", "customer-display", "customers",
    "reservations", "table-layout", "my-portal", "cash-hub",
  ],
  "Cashier": ["pos", "sales", "customers", "my-portal"],
  "Waiter": ["waiter", "my-portal"],
  "Kitchen Manager": ["kitchens", "order-status", "items", "production", "stock", "warehouse-dashboard", "transfers", "demands", "my-portal"],
  "Kitchen Staff": ["kitchens", "my-portal"],
  "Delivery Manager": ["delivery", "order-status", "sales", "my-portal", "cash-hub", "website-orders"],
  "Store Manager": [
    "items", "stock", "warehouses", "warehouse-dashboard", "production", "purchases", "suppliers",
    "transfers", "demands", "my-portal",
  ],
  "Accountant": [
    "dashboard", "sales", "purchases", "suppliers", "supplier-dues",
    "expenses", "reports", "my-portal", "transfers",
  ],
  "Rider": ["rider-portal", "my-portal"],
  "Customer Screen": ["customer-display"],
};

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar?: string | null;
  phone?: string | null;
  branch?: string | null;
  outletId?: string | null;
  /** Away from the branch Wi-Fi: only My shift (schedule and leave) works. Kept up to date by BranchNetworkGuard. */
  offNetwork?: boolean;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** Signs in. Returns null on success, the reason to show on a failure, or the next step (own password, code). */
  login: (email: string, password: string) => Promise<string | TwoFactorChallenge | PasswordStep | null>;
  /** Ends a sign-in that needed another step. */
  finishLogin: (user: AuthUser) => void;
  logout: () => void;
  hasPermission: (module: string) => boolean;
  updateUser: (updates: Partial<User>) => void;
}

/** What the role may open. ProtectedRoute asks this, not hasPermission: losing the Wi-Fi must not close POS and drop its cart. */
export function roleCan(role: string, module: string): boolean {
  // Super Admin exclusions — branch-level PANEL pages that don't apply to chain HQ
  if (role === "Super Admin") {
    const superAdminExcluded = [
      "purchase-requests", // outlet-specific stock requests
      "pos",               // branch POS terminal
      "self-order",        // branch self-order kiosk
      "kitchens",          // branch kitchen panel
      "rider-portal",      // branch delivery riders
      "waiter",            // branch floor / waiter panel
      "customer-display",  // branch customer display screen
      "cancellation-requests", // branch order cancellations
      "website-orders",    // branch website orders inbox
      "table-layout",      // branch floor table layout
      "cash-hub",          // branch cash hub settlement panel
      // "order-status" is intentionally NOT excluded — Super Admin can monitor chain-wide orders
    ];
    if (superAdminExcluded.includes(module)) return false;
  }
  const perms = rolePermissions[role] || [];
  return perms.includes("*") || perms.includes(module);
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const stored = localStorage.getItem("ovenisto_user");
    return stored ? JSON.parse(stored) : null;
  });
  const [isLoading, setIsLoading] = useState(false);

  // On mount: validate session — re-fetch user if token exists
  useEffect(() => {
    const token = getAccessToken();
    const stored = localStorage.getItem("ovenisto_user");

    if (!token) {
      // No access token — clear stale user data and force login
      if (stored) {
        clearTokens();
        localStorage.removeItem("ovenisto_user");
        setUser(null);
      }
      return;
    }

    // Token exists — fetch fresh user data from API (validates token against DB)
    setIsLoading(true);
    authService.getMe()
      .then((data) => {
        const authUser: User = {
          id: data.id,
          name: data.name,
          email: data.email,
          role: data.role,
          avatar: data.avatar,
          phone: data.phone,
          branch: data.branch,
          outletId: data.outletId,
          offNetwork: data.offNetwork,
        };
        setUser(authUser);
        localStorage.setItem("ovenisto_user", JSON.stringify(authUser));
      })
      .catch((err) => {
        // Only a genuine 401 (token invalid/expired and refresh failed) means the session is
        // actually gone. A network-type error (offline — no connectivity to even ask the server)
        // is NOT the same thing: force-logging out here would make the offline order queue
        // unusable, since simply opening/reloading POS or Waiter Panel with no internet would
        // sign the cashier out from underneath them. Keep the existing localStorage session in
        // that case and let the app proceed — it re-validates next time a real API call
        // succeeds (or genuinely 401s).
        if (err instanceof ApiError && err.status === 401) {
          clearTokens();
          localStorage.removeItem("ovenisto_user");
          setUser(null);
        }
      })
      .finally(() => setIsLoading(false));
  }, []);

  // Keep one connection open for every signed-in person, whatever page they are on: Users & access shows
  // who is online from it. Runs again after getMe, which reconnects a socket refused for an expired token.
  useEffect(() => {
    if (user) getSocket();
  }, [user]);

  const finishLogin = useCallback((data: AuthUser) => {
    const authUser: User = {
      id: data.id,
      name: data.name,
      email: data.email,
      role: data.role,
      avatar: data.avatar,
      phone: data.phone,
      branch: data.branch,
      outletId: data.outletId,
      offNetwork: data.offNetwork,
    };
    setUser(authUser);
    localStorage.setItem("ovenisto_user", JSON.stringify(authUser));
    resetSocket();
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<string | TwoFactorChallenge | PasswordStep | null> => {
    try {
      const data = await authService.login(email, password);
      if ("twoFactor" in data || "passwordStep" in data) return data;
      finishLogin(data);
      return null;
    } catch (err) {
      return err instanceof ApiError ? err.message : "Couldn't reach the server. Check the internet and try again.";
    }
  }, [finishLogin]);

  const logout = useCallback(async () => {
    await authService.logout();
    // Drop the authenticated socket too — logout does not reload the page, so it
    // would otherwise carry this user's outlet room into the next user's session.
    resetSocket();
    setUser(null);
    localStorage.removeItem("ovenisto_user");
    localStorage.removeItem("ovenisto_selected_outlet");
    sessionStorage.removeItem("ovenisto_user");
  }, []);

  const hasPermission = useCallback((module: string) =>
    !!user && roleCan(user.role, module) && (!user.offNetwork || module === "my-portal"), [user]);

  const updateUser = useCallback((updates: Partial<User>) => {
    setUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, ...updates };
      localStorage.setItem("ovenisto_user", JSON.stringify(updated));
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, isLoading, login, finishLogin, logout, hasPermission, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};
