import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus, Search, Pencil, Ban, Shield, User, Mail, Phone, Lock, Building2,
  UserCheck, Crown, Sparkles, CheckCircle2, AlertCircle, Info, KeyRound,
  Users as UsersIcon, Check, Loader2, RotateCcw, Smartphone, Eye, ShieldCheck, UserPlus, History
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/ui/page-header";
import { toast } from "sonner";
import { PASSWORD_MIN } from "@/lib/password";
import { userService, type UserRecord, type UnlinkedEmployee } from "@/services/user.service";
import { outletService, type OutletRecord } from "@/services/outlet.service";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { canManageRole } from "@/lib/userRank";
import { accountStatusLabel, savedMessage } from "@/lib/accountApproval";
import { AccountApprovals } from "@/components/users/AccountApprovals";
import { AccountActivity } from "@/components/users/AccountActivity";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const roleColors: Record<string, string> = {
  "Super Admin": "bg-primary/15 text-primary border-primary/30",
  Admin: "bg-destructive/15 text-destructive border-destructive/30",
  Manager: "bg-info/15 text-info border-info/30",
  "Floor Manager": "bg-success/15 text-success border-success/30",
  Cashier: "bg-success/15 text-success border-success/30",
  Waiter: "bg-warning/15 text-warning dark:text-warning border-warning/30",
  "Kitchen Manager": "bg-primary/15 text-primary border-primary/30",
  "Kitchen Staff": "bg-primary/15 text-primary border-primary/30",
  "Delivery Manager": "bg-info/15 text-info border-info/30",
  "Store Manager": "bg-info/15 text-info border-info/30",
  Accountant: "bg-success/15 text-success border-success/30",
  Rider: "bg-warning/15 text-warning border-warning/30",
  "Customer Screen": "bg-muted text-muted-foreground border-border",
};

const roles = [
  "Super Admin", "Admin", "Manager", "Floor Manager", "Cashier", "Waiter",
  "Kitchen Manager", "Kitchen Staff", "Delivery Manager", "Store Manager",
  "Accountant", "Rider", "Customer Screen",
];

const modules = [
  "Dashboard", "POS", "Kitchen", "Waiter", "Menu Items", "Stock/Inventory",
  "Production", "Sales", "Customers", "Delivery", "Purchases", "Expenses",
  "Reports", "Users", "Settings", "My Portal", "Attendance",
];
const permTypes = ["view", "create", "edit", "delete"];

const rolePresets: Record<string, Record<string, string[]>> = {
  "Super Admin": Object.fromEntries(modules.map(m => [m, ["view", "create", "edit", "delete"]])),
  Admin: Object.fromEntries(modules.map(m => [m, ["view", "create", "edit", "delete"]])),
  Manager: Object.fromEntries(modules.map(m => [m, m === "Users" || m === "Settings" ? ["view"] : ["view", "create", "edit", "delete"]])),
  "Floor Manager": Object.fromEntries(modules.map(m => [m,
    ["Dashboard", "Waiter", "Customers", "My Portal", "Attendance"].includes(m) ? ["view", "create", "edit", "delete"] :
    m === "Kitchen" || m === "Sales" ? ["view"] : []])),
  Cashier: Object.fromEntries(modules.map(m => [m,
    m === "POS" || m === "Sales" ? ["view", "create"] :
    ["Dashboard", "Customers", "My Portal", "Attendance"].includes(m) ? ["view"] : []])),
  Waiter: Object.fromEntries(modules.map(m => [m,
    m === "Waiter" ? ["view", "create", "edit"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  "Kitchen Manager": Object.fromEntries(modules.map(m => [m,
    ["Kitchen", "Menu Items", "Production"].includes(m) ? ["view", "create", "edit", "delete"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  "Kitchen Staff": Object.fromEntries(modules.map(m => [m,
    m === "Kitchen" ? ["view", "create", "edit"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  "Delivery Manager": Object.fromEntries(modules.map(m => [m,
    m === "Delivery" ? ["view", "create", "edit", "delete"] :
    m === "Sales" ? ["view", "create"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  "Store Manager": Object.fromEntries(modules.map(m => [m,
    ["Stock/Inventory", "Production", "Purchases", "Menu Items"].includes(m) ? ["view", "create", "edit", "delete"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  Accountant: Object.fromEntries(modules.map(m => [m,
    ["Sales", "Purchases", "Expenses", "Reports"].includes(m) ? ["view", "create", "edit"] :
    m === "Customers" ? ["view"] :
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  Rider: Object.fromEntries(modules.map(m => [m,
    m === "My Portal" || m === "Attendance" ? ["view"] : []])),
  "Customer Screen": Object.fromEntries(modules.map(m => [m,
    m === "Dashboard" ? ["view"] : []])),
};

// Roles that should be scoped to a specific branch
const branchScopedRoles = ["Admin", "Manager", "Floor Manager", "Kitchen Manager", "Store Manager", "Delivery Manager", "Cashier", "Waiter", "Kitchen Staff", "Accountant", "Rider", "Customer Screen"];

// Auto-format phone as 03XX-XXXXXXX (11 digits)
const formatPhone = (val: string): string => {
  const digits = val.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
};

const Users = () => {
  const queryClient = useQueryClient();
  const { user: authUser } = useAuth();
  const isAdminOrHigher = ["Super Admin", "Admin"].includes(authUser?.role ?? "");
  const isManager = authUser?.role === "Manager";

  // Roles manager is NOT allowed to create or see
  const ownerRoles = ["Admin", "Super Admin"];

  // Nobody gives a role equal to or above their own (a Super Admin may give any).
  const actorRole = authUser?.role ?? "";
  const isSuperAdmin = actorRole === "Super Admin";
  const availableRoles = roles.filter(r => canManageRole(actorRole, r));

  // Roles that can be created without linking an onboarded Employee
  const independentRoles = ["Super Admin", "Admin", "Customer Screen"];
  const ownerModeRoles = availableRoles.filter(r => independentRoles.includes(r));
  const employeeModeRoles = availableRoles.filter(r => !independentRoles.includes(r));

  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState<string>("all");
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", role: "Cashier", password: "", branch: "", outletId: "" });
  const [perms, setPerms] = useState<Record<string, string[]>>(rolePresets["Cashier"]);
  const [saving, setSaving] = useState(false);
  // In the address, so an alert can open the right tab even when this page is already showing.
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.get("tab");
  const tab = asked === "approvals" || (asked === "activity" && isAdminOrHigher) ? asked : "accounts";
  const [statusTarget, setStatusTarget] = useState<UserRecord | null>(null);
  const [codeTarget, setCodeTarget] = useState<UserRecord | null>(null);
  const [outlets, setOutlets] = useState<OutletRecord[]>([]);
  const [unlinkedEmployees, setUnlinkedEmployees] = useState<UnlinkedEmployee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("none");
  const [accountMode, setAccountMode] = useState<"employee" | "owner">("employee");

  const { data: list = [], isLoading: loading } = useQuery({
    queryKey: ["users"],
    queryFn: () => userService.getUsers({ limit: 100 }).then(r => r.data),
  });

  const { data: onlineIds, refetch: refetchOnline } = useQuery({
    queryKey: ["users-online"],
    queryFn: () => userService.getOnlineIds(),
    staleTime: 0,
  });
  useVisiblePolling(refetchOnline, 60_000);
  // You are online by definition; right after a reload the server may not have your new connection yet.
  const online = useMemo(() => new Set([...(onlineIds ?? []), authUser?.id]), [onlineIds, authUser?.id]);

  // Fetch outlets for the dropdown
  useEffect(() => {
    outletService.getOutlets().then(setOutlets).catch(() => {});
  }, []);

  const filtered = useMemo(() => {
    return list.filter((u) => {
      if (isManager && ownerRoles.includes(u.role)) return false;
      const matchesSearch = u.name.toLowerCase().includes(search.toLowerCase()) || u.email.toLowerCase().includes(search.toLowerCase());
      const matchesRole = filterRole === "all" || u.role === filterRole;
      return matchesSearch && matchesRole && (!onlineOnly || online.has(u.id));
    });
  }, [list, isManager, search, filterRole, onlineOnly, online]);
  const onlineCount = list.filter((u) => online.has(u.id) && !(isManager && ownerRoles.includes(u.role))).length;

  const stats = useMemo(() => {
    const count = (status: string) => list.filter(u => u.status === status).length;
    return { total: list.length, active: count("active"), suspended: count("inactive"), waiting: count("pending") };
  }, [list]);

  // A save can come back as a request for the owner; refresh the lists that show it.
  const refreshAccounts = () => {
    queryClient.invalidateQueries({ queryKey: ["users"] });
    queryClient.invalidateQueries({ queryKey: ["account-approvals"] });
    queryClient.invalidateQueries({ queryKey: ["account-activity"] });
  };

  const openAdd = () => {
    setEditingId(null);
    const defaultRole = "Cashier";
    setForm({ name: "", email: "", phone: "", role: defaultRole, password: "", branch: "", outletId: "" });
    setPerms(rolePresets[defaultRole]);
    setSelectedEmployeeId("none");
    setAccountMode("employee");
    setUnlinkedEmployees([]);
    userService.getUnlinkedEmployees()
      .then(setUnlinkedEmployees)
      .catch((err) => console.error("Failed to fetch unlinked employees", err));
    setShowDialog(true);
  };

  const handleModeChange = (mode: "employee" | "owner") => {
    setAccountMode(mode);
    setSelectedEmployeeId("none");
    const defaultRole = mode === "owner"
      ? (ownerModeRoles[0] || "Customer Screen")
      : "Cashier";
    setForm(p => ({ ...p, name: "", email: "", phone: "", outletId: "", role: defaultRole }));
    setPerms(rolePresets[defaultRole] || {});
  };

  const openEdit = (u: UserRecord) => {
    if (isManager) return;
    setEditingId(u.id);
    setForm({ name: u.name, email: u.email, phone: u.phone || "", role: u.role, password: "", branch: u.branch || u.outlet?.name || "", outletId: u.outletId || "" });
    setPerms(rolePresets[u.role] || rolePresets["Cashier"]);
    setShowDialog(true);
  };

  const handleEmployeeSelect = (empId: string) => {
    setSelectedEmployeeId(empId);
    if (empId === "none") {
      setForm(p => ({ ...p, name: "", email: "", phone: "", outletId: "" }));
      return;
    }
    const emp = unlinkedEmployees.find(e => e.id === empId);
    if (emp) {
      const fullName = [emp.firstName, emp.lastName].filter(Boolean).join(" ");
      const empDesig = emp.designation.toLowerCase();
      // The exact name first: "Kitchen Manager" also contains "Manager", and would get that bigger role.
      const matchingRole = availableRoles.find(r => r.toLowerCase() === empDesig) ?? availableRoles.find(r =>
        empDesig.includes(r.toLowerCase()) ||
        r.toLowerCase().includes(empDesig)
      );

      setForm(p => ({
        ...p,
        name: fullName,
        email: emp.email || "",
        phone: emp.phone || "",
        outletId: emp.outletId || "",
        role: matchingRole || p.role
      }));
      if (matchingRole) {
        setPerms(rolePresets[matchingRole] || {});
      }
    }
  };

  const handleRoleChange = (role: string) => {
    setForm(p => ({ ...p, role }));
    setPerms(rolePresets[role] || {});
  };

  const togglePerm = (mod: string, perm: string) => {
    setPerms(p => {
      const current = p[mod] || [];
      return { ...p, [mod]: current.includes(perm) ? current.filter(pp => pp !== perm) : [...current, perm] };
    });
  };

  const applyPreset = (presetType: "full" | "view" | "default") => {
    if (presetType === "full") {
      setPerms(Object.fromEntries(modules.map(m => [m, ["view", "create", "edit", "delete"]])));
    } else if (presetType === "view") {
      setPerms(Object.fromEntries(modules.map(m => [m, ["view"]])));
    } else {
      setPerms(rolePresets[form.role] || {});
    }
    toast.info(`Permissions reset to ${presetType === "full" ? "Full Access" : presetType === "view" ? "View Only" : "Role Default"}`);
  };

  const handleSave = async () => {
    if (!editingId && accountMode === "employee" && selectedEmployeeId === "none") {
      toast.error("Please select an onboarded employee to grant a login");
      return;
    }
    if (!form.name || !form.email) { toast.error("Name and email are required"); return; }
    
    const lowerEmail = form.email.trim().toLowerCase();
    const cleanPhone = form.phone.trim();
    if (cleanPhone && cleanPhone.replace(/\D/g, "").length !== 11) {
      toast.error("Phone number must be exactly 11 digits (03XX-XXXXXXX)");
      return;
    }
    if (list.some(u => u.id !== editingId && u.email.trim().toLowerCase() === lowerEmail)) {
      toast.error(`Email "${form.email}" is already used by another user!`);
      return;
    }
    if (cleanPhone && list.some(u => u.id !== editingId && (u.phone || "").trim() === cleanPhone)) {
      toast.error(`Phone number "${form.phone}" is already used by another user!`);
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        const updates: any = { name: form.name, email: form.email, phone: form.phone || null, role: form.role };
        if (form.outletId) updates.outletId = form.outletId;
        if (form.password && form.password.length < PASSWORD_MIN) { toast.error(`The password needs at least ${PASSWORD_MIN} characters`); setSaving(false); return; }
        if (form.password) updates.password = form.password;
        const saved = await userService.updateUser(editingId, updates);
        toast.success(savedMessage(saved.pendingApproval, "User updated successfully"));
      } else {
        if (form.password.length < PASSWORD_MIN) { toast.error(`Give a temporary password of at least ${PASSWORD_MIN} characters`); setSaving(false); return; }
        const created = await userService.createUser({
          name: form.name,
          email: form.email,
          password: form.password,
          phone: form.phone || null,
          role: form.role,
          outletId: form.outletId || null,
          employeeId: accountMode === "employee" ? selectedEmployeeId : null,
        });
        toast.success(savedMessage(created.pendingApproval, "User account created successfully"));
      }
      setShowDialog(false);
      setEditingId(null);
      refreshAccounts();
    } catch (err: any) {
      toast.error(err.message || "Failed to save user");
    } finally {
      setSaving(false);
    }
  };

  // Accounts are never deleted: suspending signs the person out and keeps their history.
  const handleCodeReset = async () => {
    if (!codeTarget) return;
    try {
      await userService.resetTwoFactor(codeTarget.id);
      toast.success("Authenticator reset");
      refreshAccounts();
    } catch (err: any) {
      toast.error(err.message || "Could not reset the authenticator");
    }
  };

  const handleStatusChange = async () => {
    if (!statusTarget) return;
    const suspend = statusTarget.status === "active";
    try {
      const saved = await userService.updateUser(statusTarget.id, { status: suspend ? "inactive" : "active" });
      toast.success(savedMessage(saved.pendingApproval, suspend ? "Account suspended" : "Account reactivated"));
      refreshAccounts();
    } catch (err: any) {
      toast.error(err.message || "Could not change the account");
    }
  };

  const selectedEmployeeObj = useMemo(() => {
    return unlinkedEmployees.find(e => e.id === selectedEmployeeId);
  }, [unlinkedEmployees, selectedEmployeeId]);

  if (loading) return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><Skeleton className="h-8 w-48" /><Skeleton className="h-10 w-32" /></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
      </div>
      <Card className="shadow-sm"><CardContent className="pt-6 space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</CardContent></Card>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Shield className="h-5 w-5" />}
        title="Users & Permissions"
        subtitle="Manage login accounts, branch access, and security permissions"
        actions={
          (isAdminOrHigher || isManager) ? (
            <Button size="sm" className="gap-1.5 active:scale-95 transition-all" onClick={openAdd}>
              <Plus className="h-4 w-4" /> Add User Account
            </Button>
          ) : undefined
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Total Accounts", value: stats.total, icon: UsersIcon, tone: "text-foreground" },
          { label: "Active", value: stats.active, icon: CheckCircle2, tone: "text-success" },
          { label: "Suspended", value: stats.suspended, icon: Ban, tone: "text-foreground" },
          { label: "New accounts waiting", value: stats.waiting, icon: UserPlus, tone: stats.waiting ? "text-warning" : "text-foreground" },
        ].map(({ label, value, icon: Icon, tone }) => (
          <Card key={label}>
            <CardContent className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</p>
                <p className={cn("text-3xl font-semibold tabular-nums leading-none mt-2", tone)}>{value}</p>
              </div>
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground sm:flex">
                <Icon className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Main Table Card */}
      <Tabs value={tab} onValueChange={(t) => setSearchParams(t === "accounts" ? {} : { tab: t }, { replace: true })} className="space-y-4">
        {(isAdminOrHigher || isManager) && (
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="accounts" className="rounded-lg gap-2 px-4 h-9 motion-safe:transition-all motion-safe:active:scale-95"><UsersIcon className="h-4 w-4" /> Accounts</TabsTrigger>
            <TabsTrigger value="approvals" className="rounded-lg gap-2 px-4 h-9 motion-safe:transition-all motion-safe:active:scale-95"><ShieldCheck className="h-4 w-4" /> Approvals</TabsTrigger>
            {isAdminOrHigher && <TabsTrigger value="activity" className="rounded-lg gap-2 px-4 h-9 motion-safe:transition-all motion-safe:active:scale-95"><History className="h-4 w-4" /> Activity</TabsTrigger>}
          </TabsList>
        )}
        <TabsContent value="accounts" className="mt-0">
      <Card className="overflow-hidden motion-safe:animate-in fade-in slide-in-from-bottom-2 duration-300">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff by name or email..."
                className="pl-9 h-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              {onlineIds && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-pressed={onlineOnly}
                  title="Show only staff who have the app open now"
                  onClick={() => setOnlineOnly((v) => !v)}
                  className={cn("h-9 gap-2 text-xs whitespace-nowrap motion-safe:transition-all motion-safe:active:scale-95", onlineOnly && "border-success bg-success/10 text-success hover:bg-success/15 hover:text-success")}
                >
                  <span className="h-2 w-2 rounded-full bg-success motion-safe:animate-pulse" /> Online now
                  <span className="font-semibold tabular-nums">{onlineCount}</span>
                </Button>
              )}
              <Select value={filterRole} onValueChange={setFilterRole}>
                <SelectTrigger className="h-9 min-w-0 flex-1 text-xs sm:w-[180px] sm:flex-none">
                  <SelectValue placeholder="Filter by role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles ({list.length})</SelectItem>
                  {roles.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="text-center py-12">
              <Shield className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-30" />
              <p className="text-sm font-semibold text-foreground">No matching user accounts found</p>
              <p className="text-xs text-muted-foreground mt-1">Try adjusting your search or filters.</p>
              <Button size="sm" className="mt-4 gap-1.5" onClick={openAdd}>
                <Plus className="h-4 w-4" /> Add User
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto md:max-h-[max(16rem,calc(100dvh-30rem))] md:overflow-y-auto">
              <Table>
                <TableHeader className="md:sticky md:top-0 md:z-10 bg-card">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-12 text-center">#</TableHead>
                    <TableHead>Staff Member</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Branch / Outlet</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last login</TableHead>
                    <TableHead className="text-right pr-4">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((u, i) => (
                    <TableRow key={u.id} className="hover:bg-muted/30 transition-colors motion-safe:animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">{i + 1}</TableCell>
                      <TableCell className="font-semibold text-sm text-foreground">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-primary/10 ring-1 ring-primary/20 text-primary flex items-center justify-center font-semibold text-xs shrink-0">
                            {u.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <span className="flex items-center gap-1.5 whitespace-nowrap">
                              {u.name}
                              {online.has(u.id) && (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-success motion-safe:animate-in motion-safe:fade-in">
                                  <span className="h-2 w-2 rounded-full bg-success" /> Online
                                </span>
                              )}
                            </span>
                            <span className="block text-xs font-mono font-normal text-muted-foreground">{u.email}</span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground">{u.phone || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("text-[11px] font-semibold px-2 py-0.5 whitespace-nowrap", roleColors[u.role] || "")}>
                          {u.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {u.outlet?.name ? (
                          <span className="flex items-center gap-1 whitespace-nowrap">
                            <Building2 className="h-3 w-3 text-muted-foreground shrink-0" />
                            {u.outlet.name}
                          </span>
                        ) : u.branch || "Chain-wide / All"}
                      </TableCell>
                      <TableCell>
                        {(() => {
                          const { label, tone } = accountStatusLabel(u.status);
                          return (
                            <Badge variant="secondary" className={cn("text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap", {
                              success: "bg-success/15 text-success border-success/30",
                              destructive: "bg-destructive/15 text-destructive border-destructive/30",
                              warning: "bg-warning/15 text-warning border-warning/30",
                              muted: "bg-muted text-muted-foreground",
                            }[tone])}>
                              {label}
                            </Badge>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {u.lastLogin ? new Date(u.lastLogin).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never"}
                      </TableCell>
                      <TableCell className="text-right pr-4">
                        <div className="flex items-center justify-end gap-1">
                          {isAdminOrHigher && u.id !== authUser?.id && canManageRole(actorRole, u.role) && (
                            <>
                              <Button aria-label="Edit" variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted motion-safe:active:scale-95" onClick={() => openEdit(u)}>
                                <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                              </Button>
                              {u.twoFactorOn && (
                                <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs whitespace-nowrap motion-safe:active:scale-95" onClick={() => setCodeTarget(u)}>
                                  <Smartphone className="h-3.5 w-3.5" /> Reset code
                                </Button>
                              )}
                              {u.status === "active" ? (
                                <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive motion-safe:active:scale-95" onClick={() => setStatusTarget(u)}>
                                  <Ban className="h-3.5 w-3.5" /> Suspend
                                </Button>
                              ) : u.status === "inactive" ? (
                                <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs whitespace-nowrap motion-safe:active:scale-95" onClick={() => setStatusTarget(u)}>
                                  <RotateCcw className="h-3.5 w-3.5" /> Reactivate
                                </Button>
                              ) : null}
                            </>
                          )}
                          {isAdminOrHigher && u.id === authUser?.id && (
                            <span className="text-[11px] text-muted-foreground italic">You</span>
                          )}
                          {isAdminOrHigher && u.id !== authUser?.id && !canManageRole(actorRole, u.role) && (
                            <span className="text-[11px] text-muted-foreground italic">Protected</span>
                          )}
                          {isManager && (
                            <span className="text-[11px] text-muted-foreground italic">View only</span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>
        {(isAdminOrHigher || isManager) && (
          <TabsContent value="approvals" className="mt-0"><AccountApprovals canDecide={isAdminOrHigher} meId={authUser?.id} /></TabsContent>
        )}
        {isAdminOrHigher && <TabsContent value="activity" className="mt-0"><AccountActivity /></TabsContent>}
      </Tabs>

      <AlertDialog open={!!statusTarget} onOpenChange={(open) => !open && setStatusTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{statusTarget?.status === "active" ? "Suspend" : "Reactivate"} {statusTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {statusTarget?.status === "active"
                ? "They are signed out at once and cannot sign in. Their history stays. You can switch the account back on later."
                : "They will be able to sign in again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStatusChange}>{statusTarget?.status === "active" ? "Suspend" : "Reactivate"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>


      <AlertDialog open={!!codeTarget} onOpenChange={(open) => !open && setCodeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset the authenticator for {codeTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this when they lost their phone. Their old codes stop working, and whoever signs in next with their password sets up a new phone, so tell them to do it now.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleCodeReset}>Reset</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── POLISHED ADD / EDIT USER DIALOG ── */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto p-0 gap-0 border-border/80 shadow-2xl">
          {/* Custom Header */}
          <DialogHeader className="px-4 sm:px-6 pt-5 pb-4 border-b border-border/60 bg-muted/40">
            <div className="flex items-center gap-3">
              <div className="shrink-0 p-2.5 rounded-xl bg-primary/10 border border-primary/30 text-primary">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold tracking-tight flex items-center gap-2">
                  {editingId ? "Edit Staff User Account" : "Grant User Access"}
                  {editingId && (
                    <Badge variant="outline" className={cn("text-[10px] px-2 py-0 font-bold", roleColors[form.role])}>
                      {form.role}
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  {editingId
                    ? "Update credentials, role assignment, and granular access permissions."
                    : "Create a login account for an onboarded employee or administrative user."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="p-4 sm:p-6 space-y-6">
            {/* Mode Switcher (Add User mode only) */}
            {!editingId && (
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">Account Classification</label>
                <Tabs value={accountMode} onValueChange={(v) => handleModeChange(v as "employee" | "owner")} className="w-full">
                  <TabsList className="grid h-auto w-full grid-cols-1 rounded-xl bg-muted/60 p-1 sm:h-12 sm:grid-cols-2">
                    <TabsTrigger value="employee" className="rounded-lg text-xs font-bold gap-2 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm">
                      <UserCheck className="h-4 w-4 text-primary" />
                      Employee Login Account
                    </TabsTrigger>
                    <TabsTrigger value="owner" className="rounded-lg text-xs font-bold gap-2 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm">
                      <Crown className="h-4 w-4 text-primary" />
                      Administrative / Kiosk Account
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            )}

            {/* Employee Selection Section (Only in Add + Employee mode) */}
            {!editingId && accountMode === "employee" && (
              <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-primary">
                    <UserPlus className="h-4 w-4" />
                    Step 1: Select Onboarded Employee
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {unlinkedEmployees.length} employee{unlinkedEmployees.length !== 1 ? "s" : ""} waiting for login
                  </span>
                </div>

                {unlinkedEmployees.length === 0 ? (
                  <div className="p-3.5 rounded-lg bg-card border border-border/80 text-xs text-muted-foreground flex items-center justify-between">
                    {/* A Super Admin has no "Add Employee" on Staff records: that page is the branch Admin's. */}
                    <span>{isSuperAdmin ? "Nobody is waiting for a login. The branch Admin first adds the person in Staff records, then they show here." : "No unlinked employees found waiting for a login."}</span>
                    {!isSuperAdmin && (
                      <Link to="/employees" className="text-primary font-bold hover:underline flex items-center gap-1">
                        Onboard Employee →
                      </Link>
                    )}
                  </div>
                ) : (
                  <Select value={selectedEmployeeId} onValueChange={handleEmployeeSelect}>
                    <SelectTrigger className="h-10 bg-card border-primary/30 text-xs font-semibold">
                      <SelectValue placeholder="-- Choose an onboarded staff member --" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs text-muted-foreground">
                        -- Select Employee --
                      </SelectItem>
                      {unlinkedEmployees.map((emp) => (
                        <SelectItem key={emp.id} value={emp.id} className="text-xs">
                          <span className="font-bold">{emp.firstName} {emp.lastName || ""}</span>
                          <span className="text-muted-foreground"> — {emp.designation} {emp.outlet ? `(${emp.outlet.name})` : ""}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {selectedEmployeeObj && (
                  <div className="p-3 rounded-lg bg-card border border-primary/30 text-xs space-y-1 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">Linked Profile Details</span>
                      <Badge variant="outline" className="text-[9px] bg-primary/10 text-primary border-primary/30">
                        ✔ Auto-Filled
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">{selectedEmployeeObj.firstName} {selectedEmployeeObj.lastName}</span> ({selectedEmployeeObj.designation})
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Form Fields Section (Gated in Add Employee mode until selected) */}
            {(!(!editingId && accountMode === "employee" && selectedEmployeeId === "none")) && (
              <div className="space-y-5 animate-in fade-in duration-200">
                {/* 1. Identity & Credentials Card */}
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    <KeyRound className="h-3.5 w-3.5 text-primary" />
                    Account Identity & Credentials
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Full Name */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        Full Name
                      </label>
                      <Input
                        disabled={selectedEmployeeId !== "none"}
                        placeholder="e.g. Awais Hanif"
                        value={form.name}
                        onChange={(e) => setForm(p => ({ ...p, name: e.target.value }))}
                        className="h-9 text-xs"
                      />
                    </div>

                    {/* Email */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                        Email Address
                      </label>
                      <Input
                        disabled={selectedEmployeeId !== "none"}
                        placeholder="e.g. staff@ovenisto.com"
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm(p => ({ ...p, email: e.target.value }))}
                        className={cn("h-9 text-xs", form.email && list.some(u => u.id !== editingId && u.email.toLowerCase() === form.email.toLowerCase()) && "border-destructive ring-1 ring-destructive/30")}
                      />
                      {form.email && list.some(u => u.id !== editingId && u.email.toLowerCase() === form.email.toLowerCase()) && (
                        <p className="text-[11px] text-destructive flex items-center gap-1 font-medium mt-1">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          This email is already registered to another user
                        </p>
                      )}
                    </div>

                    {/* Phone */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                        Mobile Phone (11 Digits)
                      </label>
                      <Input
                        disabled={selectedEmployeeId !== "none"}
                        placeholder="0300-1234567"
                        value={form.phone}
                        maxLength={12}
                        onChange={(e) => setForm(p => ({ ...p, phone: formatPhone(e.target.value) }))}
                        className={cn("h-9 text-xs font-mono", form.phone && list.some(u => u.id !== editingId && (u.phone || "") === form.phone) && "border-destructive ring-1 ring-destructive/30")}
                      />
                      {form.phone && list.some(u => u.id !== editingId && (u.phone || "") === form.phone) && (
                        <p className="text-[11px] text-destructive flex items-center gap-1 font-medium mt-1">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          This phone number is already registered to another user
                        </p>
                      )}
                    </div>

                    {/* Password */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                        {editingId ? "New temporary password (optional)" : "Temporary password"}
                      </label>
                      <Input
                        placeholder={editingId ? "Leave blank to preserve current" : "••••••••"}
                        type="password"
                        value={form.password}
                        onChange={(e) => setForm(p => ({ ...p, password: e.target.value }))}
                        maxLength={72}
                        autoComplete="new-password"
                        className="h-9 text-xs font-mono"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {form.role === "Customer Screen" ? `At least ${PASSWORD_MIN} characters.` : `At least ${PASSWORD_MIN} characters. They choose their own at the next sign-in.`}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 2. Role & Outlet Scoping Card */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      <Building2 className="h-3.5 w-3.5 text-primary" />
                      Role & Branch Scope
                    </div>
                    <Badge variant="outline" className={cn("text-[11px] font-bold px-2 py-0.5", roleColors[form.role])}>
                      {form.role}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Role Select */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground block">System Role</label>
                      <Select disabled={selectedEmployeeId !== "none"} value={form.role} onValueChange={handleRoleChange}>
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue placeholder="Select Role" />
                        </SelectTrigger>
                        <SelectContent>
                          {(editingId ? availableRoles : (accountMode === "owner" ? ownerModeRoles : employeeModeRoles)).map(r => (
                            <SelectItem key={r} value={r} className="text-xs">
                              {r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Branch / Outlet Select */}
                    {branchScopedRoles.includes(form.role) && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-foreground block">Assigned Outlet / Branch</label>
                        <Select disabled={selectedEmployeeId !== "none"} value={form.outletId} onValueChange={(val) => setForm(p => ({ ...p, outletId: val }))}>
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue placeholder="Select Outlet" />
                          </SelectTrigger>
                          <SelectContent>
                            {outlets.map(o => (
                              <SelectItem key={o.id} value={o.id} className="text-xs">
                                {o.name} ({o.code})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  {/* Role Capability Summary Card */}
                  <div className="p-3.5 rounded-xl bg-card border border-border/80 space-y-1">
                    <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Role Scope Summary</span>
                    <p className="text-xs text-foreground leading-relaxed">
                      {form.role === "Super Admin" && "Full administrative control across all restaurant branches, system configurations, and security settings."}
                      {form.role === "Admin" && "Full administrative authority restricted to the assigned branch/outlet."}
                      {form.role === "Manager" && "Manages branch operations — POS, kitchen, sales, inventory, expenses, and operational reports."}
                      {form.role === "Floor Manager" && "Manages dining area — waiters, tables, reservations, and customer display screens."}
                      {form.role === "Cashier" && "POS counter sales, billing, customer management, and daily cash drawer reconciliation."}
                      {form.role === "Waiter" && "Waiter Panel access for taking dine-in orders directly from table floors."}
                      {form.role === "Kitchen Manager" && "Manages kitchen displays, recipes, menu items, variants, and production batches."}
                      {form.role === "Kitchen Staff" && "Kitchen Display System (KDS) access only — updates food preparation progress."}
                      {form.role === "Delivery Manager" && "Manages delivery orders, rider assignments, and online dispatch."}
                      {form.role === "Store Manager" && "Manages raw ingredients, stock levels, purchases, suppliers, and warehouse transfers."}
                      {form.role === "Accountant" && "Financial views — sales summaries, purchases, expenses, supplier ledgers, and P&L reports."}
                      {form.role === "Rider" && "Delivery rider portal access for active runs, attendance clock-in, and commissions."}
                      {form.role === "Customer Screen" && "Public customer-facing status monitor for takeaway order ready calls."}
                    </p>
                  </div>
                </div>

                {/* 3. Granular Module Permissions Matrix */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      <Shield className="h-3.5 w-3.5 text-primary" />
                      Granular Module Permissions
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button type="button" variant="outline" size="sm" className="h-7 text-[10px] gap-1 px-2" onClick={() => applyPreset("default")}>
                        <RotateCcw className="h-3 w-3" /> Role Preset
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="h-7 text-[10px] gap-1 px-2" onClick={() => applyPreset("view")}>
                        <Eye className="h-3 w-3" /> View Only
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="h-7 text-[10px] gap-1 px-2 text-primary" onClick={() => applyPreset("full")}>
                        <Sparkles className="h-3 w-3" /> Full Access
                      </Button>
                    </div>
                  </div>

                  <div className="border border-border/80 rounded-xl overflow-hidden shadow-sm">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-muted/60 text-muted-foreground border-b border-border/60">
                          <th className="text-left p-2.5 font-bold">System Module</th>
                          {permTypes.map(p => (
                            <th key={p} className="p-2.5 font-bold uppercase tracking-wider text-center w-20">{p}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40">
                        {modules.map(mod => (
                          <tr key={mod} className="hover:bg-muted/30 transition-colors">
                            <td className="p-2.5 font-semibold text-foreground flex items-center gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                              {mod}
                            </td>
                            {permTypes.map(perm => (
                              <td key={perm} className="p-2.5 text-center">
                                {(["Dashboard", "Sales", "Reports", "My Portal", "Attendance"].includes(mod)) && perm !== "view" ? (
                                  <span className="text-muted-foreground/75 font-mono">—</span>
                                ) : (mod === "Settings") && (perm === "create" || perm === "delete") ? (
                                  <span className="text-muted-foreground/75 font-mono">—</span>
                                ) : (
                                  <Checkbox
                                    checked={(perms[mod] || []).includes(perm)}
                                    onCheckedChange={() => togglePerm(mod, perm)}
                                    className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                                  />
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <DialogFooter className="px-4 sm:px-6 py-4 border-t border-border/60 bg-muted/40 flex flex-row items-center justify-between gap-2 sm:space-x-0">
            <Button variant="outline" size="sm" onClick={() => setShowDialog(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold gap-1.5 shadow-md active:scale-95 transition-all"
              onClick={handleSave}
              disabled={saving || (!editingId && accountMode === "employee" && selectedEmployeeId === "none")}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4 stroke-[3]" />}
              {saving ? "Saving User..." : editingId ? "Update User Account" : "Create User Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Users;
