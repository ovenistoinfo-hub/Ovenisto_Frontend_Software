import { useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { CustomerCrmTabs, CustomerTagsConsent } from "@/components/crm/CustomerCrmPanel";
import { FollowUpDialog } from "@/components/crm/FollowUpDialog";
import { customerService } from "@/services/customer.service";
import { orderService, type OrderRecord } from "@/services/order.service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Plus, ShoppingCart, DollarSign, TrendingUp, Pencil, User, Loader2, Heart } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { formatPakistaniPhone } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentBadge } from "@/components/crm/SegmentBadge";
import { TierChip } from "@/components/crm/TierChip";

const statusColor: Record<string, string> = {
  completed: "bg-success/10 text-success",
  preparing: "bg-primary/10 text-primary",
  pending: "bg-warning/10 text-warning",
  cancelled: "bg-destructive/10 text-destructive",
  ready: "bg-info/10 text-info",
};

const CustomerDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { settings } = useData();
  const { hasPermission, user } = useAuth();
  const canUseCrm = hasPermission("crm");
  const canSetCorporate = ["Super Admin", "Admin", "Manager"].includes(user?.role ?? "");
  const [followUpFor, setFollowUpFor] = useState<{ id: string; name: string } | null>(null);
  const queryClient = useQueryClient();
  const currency = settings.currency || "Rs.";

  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", phone: "", email: "", address: "", corporate: false });
  const [saving, setSaving] = useState(false);

  const { data: customer, isLoading, isError } = useQuery({
    queryKey: ["customer", id],
    queryFn: () => customerService.getCustomer(id!),
    staleTime: 0, // tags and offers consent can be changed by another staff member
    enabled: !!id,
  });

  const { data: ordersResp, isLoading: ordersLoading } = useQuery({
    queryKey: ["orders-for-customer-detail", id],
    queryFn: () => orderService.getOrders({ limit: 1000 }),
    enabled: !!customer?.name,
  });

  const customerOrders: OrderRecord[] = useMemo(() => {
    if (!customer || !ordersResp?.data) return [];
    const nameLower = customer.name.toLowerCase().trim();
    const cleanPhone = customer.phone ? customer.phone.replace(/\D/g, "") : "";
    const isDummyPhone = cleanPhone === "00000000000" || cleanPhone === "11111111111" || cleanPhone === "12345678901";

    return ordersResp.data.filter((o) => {
      const orderNameLower = (o.customerName || "").toLowerCase().trim();
      const orderPhoneClean = o.phone ? o.phone.replace(/\D/g, "") : "";

      const matchName = orderNameLower === nameLower;
      const matchPhone = !isDummyPhone && cleanPhone.length === 11 && orderPhoneClean === cleanPhone;
      return matchName || matchPhone;
    });
  }, [customer, ordersResp?.data]);

  const favoriteItems = useMemo(() => {
    if (!customerOrders.length) return [];
    const itemMap: Record<string, number> = {};
    customerOrders.forEach((o) => {
      if (o.status === "cancelled") return;
      (o.items || []).forEach((i: any) => {
        const name = i.name || i.title || "Item";
        const qty = Number(i.quantity || i.qty || 1);
        itemMap[name] = (itemMap[name] || 0) + qty;
      });
    });
    return Object.entries(itemMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [customerOrders]);

  const openEdit = () => {
    if (!customer) return;
    setEditForm({ name: customer.name, phone: customer.phone ?? "", email: customer.email ?? "", address: customer.address ?? "", corporate: customer.customerType === "corporate" });
    setShowEdit(true);
  };

  const handleEdit = async () => {
    if (!editForm.name.trim()) { toast.error("Name is required"); return; }
    if (editForm.phone.trim()) {
      const cleanPhone = editForm.phone.replace(/\D/g, "");
      if (cleanPhone.length !== 11) {
        toast.error("Phone number must be exactly 11 digits (e.g. 0300-1234567)");
        return;
      }
    }
    setSaving(true);
    try {
      const { corporate, ...details } = editForm;
      const changed = corporate !== (customer?.customerType === "corporate");
      await customerService.updateCustomer(id!, { ...details, ...(changed ? { customerType: corporate ? "corporate" : "regular" } : {}) });
      queryClient.invalidateQueries({ queryKey: ["customer", id] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      setShowEdit(false);
      toast.success("Customer updated");
    } catch {
      toast.error("Failed to update customer");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1,2,3,4].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
      </div>
      {[1,2,3,4,5].map(i => <Skeleton key={i} className="h-12 w-full rounded-lg mt-2" />)}
    </div>
  );

  if (isError || !customer) return (
    <div className="p-6 space-y-4">
      <p className="text-muted-foreground">Customer not found</p>
      <Link to="/customers"><Button variant="outline"><ArrowLeft className="h-4 w-4 mr-2" />Back to Customers</Button></Link>
    </div>
  );

  // A "Cash on Delivery" order with no advance collected yet hasn't actually been paid —
  // treat it the same as a Pending/Unpaid order until an advance is recorded. Mirrors the
  // canonical isSettledOrder COD check in POS.tsx / Shifts.tsx.
  const isUncollectedCOD = (o: OrderRecord) => {
    const method = (o.paymentMethod || "").toLowerCase().trim();
    return (method === "cash on delivery" || method === "cod" || method === "cash-on-delivery")
      && Number(o.advancePayment || 0) <= 0;
  };

  const totalOrdersCount = customerOrders.length > 0 ? customerOrders.length : Number(customer.totalOrders || 0);
  const totalSpentVal = customerOrders.length > 0
    ? customerOrders.reduce((sum, o) => sum + (o.status !== "cancelled" && !isUncollectedCOD(o) ? Number(o.total || 0) : 0), 0)
    : Number(customer.totalSpent || 0);
  const avgOrderVal = totalOrdersCount > 0 ? Math.round(totalSpentVal / totalOrdersCount) : 0;
  const lastOrderDate = customerOrders.length > 0
    ? (customerOrders[0].createdAt ? new Date(customerOrders[0].createdAt).toLocaleDateString() : customerOrders[0].date || "—")
    : (customer.lastOrder || "—");

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/customers"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <PageHeader
          icon={<User className="h-5 w-5" />}
          title={customer.name}
          subtitle="Customer profile and history"
          actions={<><SegmentBadge segment={customer.segment} className="text-xs px-2.5 py-0.5" />{customer.customerType === "corporate" && <Badge className="bg-info/10 text-info">Corporate</Badge>}<TierChip loyalty={customer.loyalty} />{canUseCrm && <Button variant="outline" size="sm" onClick={() => setFollowUpFor({ id: customer.id, name: customer.name })}><Plus className="h-3 w-3 mr-1" />Add follow-up</Button>}<Button variant="outline" size="sm" onClick={openEdit}><Pencil className="h-3 w-3 mr-1" />Edit</Button></>}
        />
      </div>

      <Card className="shadow-sm">
        <CardContent className="p-6 flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
          <div className="h-16 w-16 rounded-full gradient-primary flex items-center justify-center text-primary-foreground text-2xl font-bold shrink-0">
            {customer.name.charAt(0)}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 flex-1 text-sm">
            <div><span className="text-muted-foreground block">Phone</span><span className="font-medium">{formatPakistaniPhone(customer.phone) || "—"}</span></div>
            <div><span className="text-muted-foreground block">Email</span><span className="font-medium">{customer.email ?? "—"}</span></div>
            <div><span className="text-muted-foreground block">Address</span><span className="font-medium">{customer.address ?? "—"}</span></div>
            <div><span className="text-muted-foreground block">Last Order</span><span className="font-medium">{lastOrderDate}</span></div>
          </div>
        </CardContent>
      </Card>

      {canUseCrm && <CustomerTagsConsent customerId={customer.id} tags={customer.tags ?? []} marketingConsent={customer.marketingConsent ?? false} />}

      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Card className="shadow-sm"><CardContent className="p-3 sm:p-5"><div className="flex items-center gap-4"><div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-info/10 sm:flex"><ShoppingCart className="h-5 w-5 text-info" /></div><div><p className="text-xs sm:text-sm text-muted-foreground">Total Orders</p><p className="text-base sm:text-2xl font-bold tracking-tight">{totalOrdersCount}</p></div></div></CardContent></Card>
        <Card className="shadow-sm"><CardContent className="p-3 sm:p-5"><div className="flex items-center gap-4"><div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-success/10 sm:flex"><DollarSign className="h-5 w-5 text-success" /></div><div><p className="text-xs sm:text-sm text-muted-foreground">Total Spent</p><p className="text-base sm:text-2xl font-bold tracking-tight">{currency} {totalSpentVal.toLocaleString()}</p></div></div></CardContent></Card>
        <Card className="shadow-sm"><CardContent className="p-3 sm:p-5"><div className="flex items-center gap-4"><div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 sm:flex"><TrendingUp className="h-5 w-5 text-primary" /></div><div><p className="text-xs sm:text-sm text-muted-foreground">Avg Order</p><p className="text-base sm:text-2xl font-bold tracking-tight">{currency} {avgOrderVal.toLocaleString()}</p></div></div></CardContent></Card>
      </div>

      {/* Favorite Items Section */}
      {favoriteItems.length > 0 && (
        <Card className="shadow-sm border border-border/80">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold flex items-center gap-2 text-foreground">
              <Heart className="h-4.5 w-4.5 text-destructive fill-destructive" />
              Favorite Items
              <Badge variant="secondary" className="text-[10px] font-semibold bg-destructive/10 text-destructive border border-destructive/20">
                Most Ordered
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {favoriteItems.map(([name, qty]) => (
                <div
                  key={name}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-muted/40 border border-border/80 shadow-2xs hover:border-primary/40 transition-all"
                >
                  <span className="text-xs font-semibold text-foreground">{name}</span>
                  <Badge className="text-[10px] font-semibold bg-primary/15 text-primary border border-primary/30 px-1.5 py-0.5 rounded-md">
                    {qty}x
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader><CardTitle className="text-base">Order History</CardTitle></CardHeader>
        <CardContent>
          {customerOrders.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">{ordersLoading ? "Loading orders…" : "No orders found"}</p>
          ) : (
            <div className="rounded-lg border overflow-auto max-h-[calc(100vh-600px)]">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead>Order #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Items</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customerOrders.map((o) => (
                    <TableRow key={o.id} className="hover:bg-muted/30 transition-colors">
                      <TableCell className="font-medium">{o.orderNumber}</TableCell>
                      <TableCell>{o.date ? new Date(o.date).toLocaleDateString() : "—"} {o.time}</TableCell>
                      <TableCell><Badge variant="secondary">{o.type}</Badge></TableCell>
                      <TableCell>{o.items.length} items</TableCell>
                      <TableCell className="font-medium">{currency} {Number(o.total).toLocaleString()}</TableCell>
                      <TableCell><Badge variant="secondary" className={statusColor[o.status] ?? ""}>{o.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {canUseCrm && <CustomerCrmTabs customerId={customer.id} onAddFollowUp={() => setFollowUpFor({ id: customer.id, name: customer.name })} />}
      <FollowUpDialog customer={followUpFor} onClose={() => setFollowUpFor(null)} />

      <Dialog open={showEdit} onOpenChange={setShowEdit}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit Customer</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input placeholder="Name" value={editForm.name} onChange={(e) => setEditForm(p => ({ ...p, name: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label>Phone (11 Digits)</Label><Input placeholder="0300-1234567" value={editForm.phone} maxLength={12} onChange={(e) => setEditForm(p => ({ ...p, phone: formatPakistaniPhone(e.target.value) }))} /></div>
            <div className="space-y-1.5"><Label>Email</Label><Input placeholder="Email" value={editForm.email} onChange={(e) => setEditForm(p => ({ ...p, email: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label>Address</Label><Input placeholder="Address" value={editForm.address} onChange={(e) => setEditForm(p => ({ ...p, address: e.target.value }))} /></div>
            {canSetCorporate && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 p-3 transition-colors hover:bg-muted/30">
                <Label htmlFor="customer-corporate"><span className="block">Corporate customer</span><span className="text-xs font-normal text-muted-foreground">Can use deals made for the Corporate group</span></Label>
                <Switch id="customer-corporate" checked={editForm.corporate} onCheckedChange={(corporate) => setEditForm(p => ({ ...p, corporate }))} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEdit(false)}>Cancel</Button>
            <Button className="gradient-primary text-primary-foreground" onClick={handleEdit} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default CustomerDetail;
