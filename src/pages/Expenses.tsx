import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { expenseService, type ExpenseRecord } from "@/services/expense.service";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Plus, Search, FileText, Pencil, Trash2, Wallet, Eye, User, ChevronUp, X } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { TablePagination } from "@/components/TablePagination";

// Keep in step with EXPENSE_CATEGORIES in the backend's profit.rules.ts.
const categories = [
  "Utilities", "Rent", "Salary", "Bonus", "Maintenance", "Marketing", "Campaigns",
  "Packaging", "Delivery", "License & fees", "Taxes", "Customer claims", "Misc",
];

/** Shown under the category: these are easy to count twice. */
const CATEGORY_HINTS: Record<string, string> = {
  Salary: "Only pay that is not on the Payroll page.",
  Bonus: "Only bonuses that are not on the Payroll page.",
  Packaging: "Only packaging that is not kept in stock or in a recipe.",
  Taxes: "Not GST. That is already taken off the sales.",
  "Customer claims": "Money given back to a customer. Skip it if it came from the till and the cash was already counted short, or if the order was cancelled.",
};

/** "YYYY-MM-DD" from local Y/M/D parts — same reasoning as Sales.tsx's toYmd. */
function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const Expenses = () => {
  const { settings } = useData();
  const { user } = useAuth();
  const currency = settings.currency || "Rs.";
  const methods = settings.paymentMethods ?? ["Cash", "Credit Card", "Account", "JazzCash", "EasyPaisa"];
  const canManage = ['Super Admin', 'Admin', 'Manager', 'Accountant'].includes(user?.role ?? '');

  const queryClient = useQueryClient();
  const [showDialog, setShowDialog] = useState(false);
  const [showDetail, setShowDetail] = useState<ExpenseRecord | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ category: "", description: "", amount: 0, paymentMethod: "Cash" });
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);

  // Arriving from the Dashboard's "Net Profit" section pre-fills the date range (and category,
  // for an "Expenses by category" row) via ?from=&to=&category= — read once on mount, same
  // one-shot URL hydration Sales.tsx uses. No time-of-day: expenses aren't hourly.
  const [searchParams] = useSearchParams();
  const [dateFrom, setDateFrom] = useState(() => searchParams.get("from") || "");
  const [dateTo, setDateTo] = useState(() => searchParams.get("to") || "");
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get("category") || "");

  const applyPreset = (preset: "Today" | "This Week" | "This Month") => {
    const now = new Date();
    if (preset === "Today") {
      setDateFrom(toYmd(now)); setDateTo(toYmd(now));
    } else if (preset === "This Week") {
      const from = new Date(now); from.setDate(from.getDate() - 7);
      setDateFrom(toYmd(from)); setDateTo(toYmd(now));
    } else {
      setDateFrom(toYmd(new Date(now.getFullYear(), now.getMonth(), 1))); setDateTo(toYmd(now));
    }
    setActivePreset(preset);
    setPage(1);
  };
  const handleDateFrom = (v: string) => { setDateFrom(v); setActivePreset(null); setPage(1); };
  const handleDateTo = (v: string) => { setDateTo(v); setActivePreset(null); setPage(1); };
  const clearDates = () => { setDateFrom(""); setDateTo(""); setActivePreset(null); setPage(1); };
  const handleCategoryFilter = (v: string) => { setCategoryFilter(v === "all" ? "" : v); setPage(1); };

  const { data: resp, isLoading: loading } = useQuery({
    queryKey: ["expenses", { page, search, dateFrom, dateTo, categoryFilter }],
    queryFn: () => expenseService.getAll({
      page, limit: 20,
      search: search || undefined,
      from: dateFrom || undefined,
      to: dateTo || undefined,
      category: categoryFilter || undefined,
    }),
  });
  const expenses = resp?.data ?? [];
  const totalAmount = resp?.totalAmount ?? 0;
  const totalItems = resp?.meta.total ?? 0;

  const openAdd = () => { setEditingId(null); setForm({ category: "", description: "", amount: 0, paymentMethod: "Cash" }); setShowDialog(true); };
  const openEdit = (e: ExpenseRecord) => {
    setEditingId(e.id);
    setForm({
      category: e.category || "",
      description: e.description || "",
      amount: e.amount,
      paymentMethod: e.paymentMethod || "Cash",
    });
    setShowDialog(true);
  };

  const handleSave = async () => {
    if (!form.description.trim()) { toast.error("Description is required"); return; }
    if (!form.amount || form.amount <= 0) { toast.error("Enter an amount greater than 0"); return; }
    setSaving(true);
    try {
      if (editingId) {
        await expenseService.update(editingId, {
          category: form.category || undefined,
          description: form.description,
          amount: form.amount,
          paymentMethod: form.paymentMethod,
        });
        toast.success("Updated successfully");
      } else {
        await expenseService.create({
          category: form.category || undefined,
          description: form.description,
          amount: form.amount,
          paymentMethod: form.paymentMethod,
          date: new Date().toISOString().split("T")[0],
        });
        toast.success("Expense added");
      }
      setForm({ category: "", description: "", amount: 0, paymentMethod: "Cash" });
      setShowDialog(false);
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
    } catch (err: unknown) {
      toast.error((err as Error).message || "Failed to save expense");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await expenseService.delete(id);
      toast.success("Deleted");
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
    } catch (err: unknown) {
      toast.error((err as Error).message || "Failed to delete expense");
    }
  };

  if (loading) return <div className="space-y-6"><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{[1,2,3,4].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}</div><Skeleton className="h-10 w-full rounded-lg" />{[1,2,3,4,5].map(i => <Skeleton key={i} className="h-12 w-full rounded-lg mt-2" />)}</div>;

  return (
    <div className="space-y-6">
      <PageHeader icon={<Wallet className="h-5 w-5" />} title="Expenses" subtitle={`Total: ${currency} ${totalAmount.toLocaleString()}`} actions={canManage ? <Button className="gradient-primary text-primary-foreground" onClick={() => { if (showDialog) { setShowDialog(false); setEditingId(null); setForm({ category: "", description: "", amount: 0, paymentMethod: "Cash" }); } else { openAdd(); } }}>{showDialog ? <><X className="h-4 w-4 mr-2" />Close Form</> : <><Plus className="h-4 w-4 mr-2" />Add Expense</>}</Button> : undefined} />
      <Card className="shadow-sm"><CardContent className="p-5"><div className="flex items-center gap-4"><div className="h-11 w-11 rounded-xl bg-destructive/10 flex items-center justify-center shrink-0"><Wallet className="h-5 w-5 text-destructive" /></div><div className="min-w-0"><p className="text-sm text-muted-foreground truncate">Total Expenses</p><p className="text-2xl font-bold tracking-tight">{currency} {totalAmount.toLocaleString()}</p></div></div></CardContent></Card>

      {/* Inline Create / Edit Form Panel */}
      {showDialog && (
        <Card className="shadow-sm border-primary/30 bg-primary/[0.02]">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <h3 className="text-base font-semibold">{editingId ? "Edit" : "Add"} Expense</h3>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setShowDialog(false); setEditingId(null); setForm({ category: "", description: "", amount: 0, paymentMethod: "Cash" }); }}>
              <ChevronUp className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={form.category} onValueChange={(v) => setForm(p => ({ ...p, category: v }))}>
                  <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                  <SelectContent>{categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
                {CATEGORY_HINTS[form.category] && (
                  <p key={form.category} className="text-xs text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-300">{CATEGORY_HINTS[form.category]}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input list="expense-description-list" placeholder="Enter description" value={form.description} onChange={(e) => setForm(p => ({ ...p, description: e.target.value }))} />
                <datalist id="expense-description-list">
                  {[...new Set(expenses.map(e => e.description).filter(Boolean))].map(desc => <option key={desc} value={desc} />)}
                </datalist>
              </div>
              <div className="space-y-1.5">
                <Label>Amount</Label>
                <Input placeholder="Enter amount" type="number" value={form.amount || ""} onChange={(e) => setForm(p => ({ ...p, amount: Number(e.target.value) }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <Select value={form.paymentMethod} onValueChange={(v) => setForm(p => ({ ...p, paymentMethod: v }))}>
                  <SelectTrigger><SelectValue placeholder="Payment Method" /></SelectTrigger>
                  <SelectContent>{methods.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setShowDialog(false); setEditingId(null); setForm({ category: "", description: "", amount: 0, paymentMethod: "Cash" }); }}>Cancel</Button>
              <Button className="gradient-primary text-primary-foreground" onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader className="pb-3 space-y-3">
          <div className="relative max-w-sm"><Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search..." className="pl-9" /></div>

          {/* Date range + category — mirrors Sales.tsx's filter bar (no time-of-day, expenses
              aren't hourly). Seeded once from the Dashboard "Net Profit" drill-down. */}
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
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={dateFrom} onChange={handleDateFrom} placeholder="Start date" className="h-8 text-xs bg-background" /></div>
              <span className="text-xs text-muted-foreground font-medium px-0.5">to</span>
              <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><DatePicker value={dateTo} onChange={handleDateTo} min={dateFrom || undefined} placeholder="End date" className="h-8 text-xs bg-background" /></div>
              {(dateFrom || dateTo) && (
                <Button variant="ghost" size="sm" onClick={clearDates} className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md" title="Clear date filter">
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
            <Select value={categoryFilter || "all"} onValueChange={handleCategoryFilter}>
              <SelectTrigger className="h-8 w-full sm:w-44 text-xs bg-background"><SelectValue placeholder="All Categories" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {/* A drill-down category (e.g. "Uncategorized") may not be in the fixed list —
                    add it so the trigger doesn't show blank while still filtering correctly. */}
                {categoryFilter && !categories.includes(categoryFilter) && (
                  <SelectItem value={categoryFilter}>{categoryFilter}</SelectItem>
                )}
                {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {expenses.length === 0 ? (
            <div className="text-center py-12"><Wallet className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-30" /><p className="text-muted-foreground">No expenses found</p><p className="text-xs text-muted-foreground mt-1.5">Add your first expense to get started.</p><Button size="sm" className="gradient-primary text-primary-foreground mt-3" onClick={openAdd}><Plus className="h-4 w-4 mr-1" />Add Expense</Button></div>
          ) : (
            <>
              <div className="rounded-lg border overflow-auto max-h-[calc(100vh-300px)]">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-card"><TableRow className="bg-muted/50 hover:bg-muted/50"><TableHead>SN</TableHead><TableHead>Date</TableHead><TableHead>Category</TableHead><TableHead>Description</TableHead><TableHead>Amount</TableHead><TableHead>Method</TableHead><TableHead>Receipt</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
                  <TableBody>{expenses.map((e, i) => (<TableRow key={e.id} className="hover:bg-muted/30 transition-colors"><TableCell>{(page-1)*20+i+1}</TableCell><TableCell>{typeof e.date === "string" ? e.date.split("T")[0] : e.date}</TableCell><TableCell><Badge variant="secondary">{e.category}</Badge></TableCell><TableCell>{e.description}</TableCell><TableCell className="font-medium">{currency} {e.amount.toLocaleString()}</TableCell><TableCell>{e.paymentMethod}</TableCell><TableCell>{e.receipt ? <FileText className="h-4 w-4 text-success" /> : <span className="text-muted-foreground">—</span>}</TableCell><TableCell><div className="flex gap-1">
                    <Button aria-label="View" variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowDetail(e)}><Eye className="h-3 w-3" /></Button>
                    {canManage && <Button aria-label="Edit" variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(e)}><Pencil className="h-3 w-3" /></Button>}
                    {canManage && <AlertDialog><AlertDialogTrigger asChild><Button aria-label="Delete" variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" /></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this expense?</AlertDialogTitle><AlertDialogDescription>This action cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => handleDelete(e.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}
                  </div></TableCell></TableRow>))}</TableBody>
                </Table>
              </div>
              <TablePagination currentPage={page} totalItems={totalItems} onPageChange={setPage} pageSize={20} />
            </>
          )}
        </CardContent></Card>

      {/* Detail Dialog */}
      <Dialog open={!!showDetail} onOpenChange={() => setShowDetail(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <Wallet className="h-5 w-5" />
              <span>Expense Details</span>
              {showDetail && <Badge variant="secondary">{showDetail.category}</Badge>}
            </DialogTitle>
          </DialogHeader>
          {showDetail && (
            <div className="space-y-4">
              <Card className="shadow-sm">
                <CardContent className="pt-5 space-y-2">
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{showDetail.createdBy ?? "—"}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">Date: {typeof showDetail.date === "string" ? new Date(showDetail.date).toLocaleString() : showDetail.date}</div>
                </CardContent>
              </Card>
              <div className="rounded-lg border overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell><Badge variant="secondary">{showDetail.category}</Badge></TableCell>
                      <TableCell className="font-medium">{showDetail.description || "—"}</TableCell>
                      <TableCell>{showDetail.paymentMethod}</TableCell>
                      <TableCell className="text-right text-lg font-bold">{currency} {showDetail.amount.toLocaleString()}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              {showDetail.receipt && (
                <div className="flex items-center gap-2 text-sm text-success">
                  <FileText className="h-4 w-4" />Receipt attached
                </div>
              )}
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setShowDetail(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export default Expenses;
