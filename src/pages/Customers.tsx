import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { customerService } from "@/services/customer.service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Search, Eye, Plus, Users, Trash2, Loader2, Info, Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SEGMENT_META, SEGMENT_ORDER, SegmentBadge, type Segment } from "@/components/crm/SegmentBadge";
import { TierChip } from "@/components/crm/TierChip";
import { PageHeader } from "@/components/ui/page-header";
import { toast } from "sonner";
import { formatPakistaniPhone } from "@/lib/utils";
import { TablePagination } from "@/components/TablePagination";

const PAGE_SIZE = 10;
const EXPORT_LIMIT = 5000;

/** One CSV cell: quoted, and a leading = + - @ is defused so a spreadsheet never runs it as a formula. */
function csvCell(v: string | number): string {
  const t = String(v);
  const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** "YYYY-MM-DD" from local Y/M/D parts — same reasoning as Sales.tsx/Expenses.tsx's toYmd. */
function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const Customers = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { settings } = useData();
  const { user, hasPermission } = useAuth();
  const isSuperAdmin = user?.role === "Super Admin";
  const [search, setSearch] = useState("");
  // Customer group filter, seeded from ?segment= (the CRM tiles link here).
  const [segment, setSegment] = useState<Segment | "all">("all");
  const [showAdd, setShowAdd] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [offersOnly, setOffersOnly] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", email: "", address: "" });
  const [page, setPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const currency = settings.currency || "Rs.";

  // Dashboard-pill-style date range (Today/This Week/This Month + paired DatePickers), same
  // pattern as Expenses.tsx/CashHub.tsx. Optional — with none set, the page shows every
  // customer's lifetime totals (unchanged behavior); with a range set, only customers with an
  // order in that window are shown and their Orders/Total Spent/Due reflect just that window
  // (see customer.controller.ts's getCustomers).
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [activePreset, setActivePreset] = useState<string | null>(null);

  const applyPreset = (preset: "Today" | "This Week" | "This Month") => {
    const now = new Date();
    if (preset === "Today") {
      setRangeFrom(toYmd(now)); setRangeTo(toYmd(now));
    } else if (preset === "This Week") {
      const from = new Date(now); from.setDate(from.getDate() - 7);
      setRangeFrom(toYmd(from)); setRangeTo(toYmd(now));
    } else {
      setRangeFrom(toYmd(new Date(now.getFullYear(), now.getMonth(), 1))); setRangeTo(toYmd(now));
    }
    setActivePreset(preset);
    setPage(1);
  };
  const handleRangeFrom = (v: string) => { setRangeFrom(v); setActivePreset(null); setPage(1); };
  const handleRangeTo = (v: string) => { setRangeTo(v); setActivePreset(null); setPage(1); };
  const clearRange = () => { setRangeFrom(""); setRangeTo(""); setActivePreset(null); setPage(1); };

  // Arriving from the Dashboard's "Customer Analytics" section pre-fills the date range (+ a
  // specific top-customer's name into search). Re-seeds on every genuinely new navigation, not
  // just first mount — same useEffect-keyed-on-searchParams pattern used everywhere else.
  const [searchParams] = useSearchParams();
  useEffect(() => {
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const name = searchParams.get("search");
    const seg = searchParams.get("segment");
    if (seg && (SEGMENT_ORDER as string[]).includes(seg)) { setSegment(seg as Segment); setPage(1); }
    if (from || to || name) {
      if (from) setRangeFrom(from);
      if (to) setRangeTo(to);
      setActivePreset(null);
      if (name) setSearch(name);
      setPage(1);
    }
  }, [searchParams]);

  const { data: resp, isLoading, isPlaceholderData } = useQuery({
    queryKey: ["customers", { search, rangeFrom, rangeTo, segment, page }],
    placeholderData: (prev) => prev,
    queryFn: () => customerService.getCustomers({
      search: search || undefined,
      segment: segment === "all" ? undefined : segment,
      page,
      limit: PAGE_SIZE,
      from: rangeFrom || undefined,
      to: rangeTo || undefined,
    }),
  });
  const customers = resp?.data ?? [];
  const totalCustomers = resp?.meta?.total ?? 0;

  const periodActive = Boolean(rangeFrom || rangeTo);

  const formatPhoneNumber = (val: string): string => {
    const digitsOnly = val.replace(/\D/g, "").slice(0, 11);
    if (digitsOnly.length > 4) {
      return `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}`;
    }
    return digitsOnly;
  };

  /** Download the customers of the current filters (all pages), optionally only those who said yes to offers. */
  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await customerService.getCustomers({
        search: search || undefined,
        segment: segment === "all" ? undefined : segment,
        from: rangeFrom || undefined,
        to: rangeTo || undefined,
        limit: EXPORT_LIMIT,
      });
      const rows = offersOnly ? all.data.filter((c) => c.marketingConsent) : all.data;
      if (rows.length === 0) { toast.error(offersOnly ? "Nobody here has said yes to offers" : "Nothing to export"); return; }
      const head = ["Name", "Phone", "Email", "Group", "Orders", "Total spent", "Offers OK", "Tags"];
      const lines = rows.map((c) => [c.name, formatPakistaniPhone(c.phone) ?? "", c.email ?? "", c.segment ? SEGMENT_META[c.segment].label : "", c.totalOrders, c.totalSpent, c.marketingConsent ? "Yes" : "No", (c.tags ?? []).join("; ")].map(csvCell).join(","));
      const blob = new Blob(["\uFEFF" + [head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `customers-${segment === "all" ? "all" : segment}-${toYmd(new Date())}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if (all.meta.total > EXPORT_LIMIT) toast.warning(`Only the first ${EXPORT_LIMIT.toLocaleString()} of ${all.meta.total.toLocaleString()} customers were exported. Narrow the filters.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export");
    } finally {
      setExporting(false);
    }
  };

  const handleAdd = async () => {
    if (!form.name.trim()) { toast.error("Name is required"); return; }
    const cleanPhone = form.phone.replace(/\D/g, "");
    if (cleanPhone.length !== 11) { toast.error("Phone number must be exactly 11 digits (e.g. 0300-1234567)"); return; }
    setSaving(true);
    try {
      await customerService.createCustomer({ name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim() || undefined, address: form.address.trim() || undefined });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      setShowAdd(false);
      setForm({ name: "", phone: "", email: "", address: "" });
      toast.success("Customer added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add customer");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await customerService.deleteCustomer(deleteId);
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      setDeleteId(null);
      toast.success("Customer deleted");
    } catch {
      toast.error("Failed to delete customer");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Users className="h-5 w-5" />}
        title="Customers"
        subtitle="Manage your customers"
        actions={
          <>
            {hasPermission("crm") && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={offersOnly} onCheckedChange={setOffersOnly} aria-label="Export only customers who said yes to offers" />
                Offers OK only
              </label>
            )}
            <Button variant="outline" onClick={exportCsv} disabled={exporting}>
              {exporting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}Export CSV
            </Button>
            {!isSuperAdmin && <Button className="gradient-primary text-primary-foreground" onClick={() => setShowAdd(v => !v)}><Plus className="h-4 w-4 mr-2" />Add Customer</Button>}
          </>
        }
      />
      {showAdd && !isSuperAdmin && (
        <Card className="shadow-sm border-primary/30">
          <CardHeader className="pb-3"><CardTitle className="text-base">Add Customer</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Input placeholder="Name *" value={form.name} onChange={(e) => setForm(p => ({ ...p, name: e.target.value }))} />
            <Input placeholder="Phone (11 Digits) *" value={form.phone} maxLength={12} onChange={(e) => setForm(p => ({ ...p, phone: formatPhoneNumber(e.target.value) }))} />
            <Input placeholder="Email" value={form.email} onChange={(e) => setForm(p => ({ ...p, email: e.target.value }))} />
            <Input placeholder="Address" value={form.address} onChange={(e) => setForm(p => ({ ...p, address: e.target.value }))} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setShowAdd(false)}>Cancel</Button>
              <Button className="gradient-primary text-primary-foreground" onClick={handleAdd} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <Card className="shadow-sm">
        <CardHeader className="pb-3 space-y-3">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search by name or phone..." className="pl-9" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Group</span>
            <Select value={segment} onValueChange={(v) => { setSegment(v as Segment | "all"); setPage(1); }}>
              <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-40 sm:flex-none text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {SEGMENT_ORDER.map((g) => <SelectItem key={g} value={g}>{SEGMENT_META[g].label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Date range — mirrors Expenses.tsx's filter bar. Seeded from the Dashboard's
              "Customer Analytics" drill-down. */}
          <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-border/40">
            <div className="flex w-full items-center p-0.5 rounded-lg bg-muted/60 border border-border/60 shadow-sm sm:inline-flex sm:w-auto [&>button]:justify-center max-sm:[&>button]:grow max-sm:[&>button]:whitespace-nowrap max-sm:[&>button]:px-1.5">
              {(["Today", "This Week", "This Month"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${activePreset === p ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="flex w-full items-center gap-1.5 sm:inline-flex sm:w-auto">
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={rangeFrom} onChange={handleRangeFrom} placeholder="Start date" className="h-8 text-xs bg-background" /></div>
              <span className="text-xs text-muted-foreground font-medium px-0.5">to</span>
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={rangeTo} onChange={handleRangeTo} min={rangeFrom || undefined} placeholder="End date" className="h-8 text-xs bg-background" /></div>
            </div>
            {periodActive && (
              <Button variant="ghost" size="sm" onClick={clearRange} className="h-8 text-xs font-semibold rounded-xl text-muted-foreground hover:text-foreground">
                Clear Filters
              </Button>
            )}
          </div>

          {periodActive && (
            <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/40 border border-border/50 rounded-lg px-3 py-2">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                Showing only customers with activity between <strong className="text-foreground">{rangeFrom || rangeTo}</strong> and{" "}
                <strong className="text-foreground">{rangeTo || rangeFrom}</strong> — Orders/Total Spent/Due reflect this period, not lifetime.
              </span>
            </div>
          )}
        </CardHeader>
        <CardContent className={isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={isPlaceholderData}>
          {isLoading ? (
            <div className="flex justify-center items-center h-40"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : customers.length === 0 ? (
            <div className="text-center py-12"><Users className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-30" /><p className="text-muted-foreground">No customers found</p></div>
          ) : (
            <>
              <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="sticky top-0 z-10 bg-card">SN</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Name</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Group</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Phone</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Email</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Orders</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Total Spent</TableHead>
                      <TableHead className="sticky top-0 z-10 bg-card">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customers.map((c, i) => {
                      // Backend-computed already (lifetime, or period-scoped when a date range
                      // is active — see customer.controller.ts's getCustomers).
                      const totalOrdersCount = c.totalOrders;
                      const totalSpentVal = c.totalSpent;

                      return (
                        <TableRow key={c.id} className="hover:bg-muted/30 transition-colors">
                          <TableCell>{(page - 1) * PAGE_SIZE + i + 1}</TableCell>
                          <TableCell className="font-medium">{c.name}</TableCell>
                          <TableCell><div className="flex flex-wrap items-center gap-1"><SegmentBadge segment={c.segment} />{c.customerType === "corporate" && <Badge className="bg-info/10 text-info">Corporate</Badge>}<TierChip loyalty={c.loyalty} showPoints={false} /></div></TableCell>
                          <TableCell>{formatPakistaniPhone(c.phone)}</TableCell>
                          <TableCell className="text-muted-foreground">{c.email}</TableCell>
                          <TableCell>{totalOrdersCount}</TableCell>
                          <TableCell>{currency} {totalSpentVal.toLocaleString()}</TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              <Button aria-label="View" variant="ghost" size="icon" className="h-7 w-7" onClick={() => navigate(`/customers/${c.id}`)}><Eye className="h-3 w-3" /></Button>
                              <Button aria-label="Delete" variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleteId(c.id)}><Trash2 className="h-3 w-3" /></Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <TablePagination currentPage={page} totalItems={totalCustomers} pageSize={PAGE_SIZE} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Customer?</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this customer? This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Customers;
