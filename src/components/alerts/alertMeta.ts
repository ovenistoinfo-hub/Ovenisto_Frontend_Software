import {
  Banknote, CalendarCheck, CalendarOff, ChefHat, ClipboardList, Globe, Hourglass, PackageMinus, PartyPopper, Percent, Trash2, Truck, Undo2,
  UserCheck, UserCog, XCircle, Bike, MessageSquareWarning, type LucideIcon,
} from "lucide-react";
import type { AlertKind } from "@/services/alert.service";

const BAD = "text-destructive bg-destructive/10";
const WARN = "text-warning bg-warning/10";
const MAIN = "text-primary bg-primary/10";

/** Icon, colour and the page where it is dealt with. No link for people without that page's permission. */
export const alertMeta: Record<AlertKind, { Icon: LucideIcon; tone: string; url?: string; module?: string }> = {
  cash_difference: { Icon: Banknote, tone: BAD, url: "/cash-hub", module: "cash-hub" },
  refund_due: { Icon: Undo2, tone: BAD, url: "/order-status?tab=website", module: "website-orders" },
  big_discount: { Icon: Percent, tone: WARN, url: "/sales", module: "sales" },
  cancellation: { Icon: XCircle, tone: WARN, url: "/cancellation-requests?status=pending", module: "cancellation-requests" },
  website_order: { Icon: Globe, tone: BAD, url: "/order-status?tab=website", module: "website-orders" },
  kitchen_delay: { Icon: ChefHat, tone: WARN, url: "/order-status", module: "order-status" },
  delivery_returned: { Icon: Bike, tone: BAD, url: "/delivery", module: "delivery" },
  complaint: { Icon: MessageSquareWarning, tone: BAD, url: "/feedback", module: "crm" },
  low_stock: { Icon: PackageMinus, tone: WARN, url: "/warehouses", module: "warehouses" },
  expiring: { Icon: Hourglass, tone: WARN, url: "/stock/adjustments", module: "stock" },
  expired: { Icon: Trash2, tone: BAD, url: "/stock/adjustments", module: "stock" },
  purchase_request: { Icon: ClipboardList, tone: MAIN, url: "/purchase-requests", module: "purchase-requests" },
  demand: { Icon: Truck, tone: MAIN, url: "/demands", module: "demands" },
  booking: { Icon: CalendarCheck, tone: MAIN, url: "/reservations", module: "customers" },
  inquiry: { Icon: PartyPopper, tone: MAIN, url: "/event-inquiries", module: "reservations" },
  leave: { Icon: CalendarOff, tone: MAIN, url: "/attendance?tab=leaves", module: "attendance" },
  account_request: { Icon: UserCheck, tone: MAIN, url: "/users?tab=approvals", module: "users" },
  account_change: { Icon: UserCog, tone: WARN, url: "/users?tab=activity", module: "users" },
};

export function alertLink(kind: AlertKind, can: (module: string) => boolean): string | null {
  const { url, module } = alertMeta[kind];
  return url && (!module || can(module)) ? url : null;
}
