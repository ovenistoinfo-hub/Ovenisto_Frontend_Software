import { useState, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { previewCart } from "@/lib/websitePreview";
import { cn } from "@/lib/utils";

/** Form on the left, live preview on the right; the preview drops below on narrow screens. */
export const WithPreview = ({ preview, children }: { preview: ReactNode; children: ReactNode }) => (
  <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
    <div className="min-w-0 flex-1 space-y-6">{children}</div>
    <aside className="w-full space-y-6 lg:sticky lg:top-0 lg:w-80 lg:shrink-0">{preview}</aside>
  </div>
);

const PreviewCard = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card className="shadow-sm">
    <CardContent className="space-y-3 p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </CardContent>
  </Card>
);

const Line = ({ label, value, className }: { label: string; value: string; className?: string }) => (
  <div className={cn("flex justify-between gap-3", className)}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);

export function WebsitePreview(p: {
  name: string; currency: string; taxName: string; taxRate: number; open: boolean; cardPayment: boolean;
  fee: number; freeAbove: number | null; minOrder: number; prepMinutes: number; firstPct: number;
}) {
  const [subtotal, setSubtotal] = useState(1100);
  const c = previewCart({ ...p, subtotal });
  const rs = (n: number) => `${p.currency} ${Math.round(n).toLocaleString()}`;
  const free = c.deliveryFee === 0;
  const ok = p.open && c.meetsMinOrder;
  return (
    <PreviewCard title="What the customer sees">
      <label className="block text-xs text-muted-foreground">
        Example delivery cart: {rs(subtotal)}
        <input type="range" min={200} max={3000} step={100} value={subtotal} onChange={(e) => setSubtotal(Number(e.target.value))} className="mt-1 w-full accent-primary" />
      </label>
      <div className="mx-auto max-w-[290px] overflow-hidden rounded-[2rem] border-8 border-foreground/80 bg-background">
        <div className="border-b border-border bg-card px-4 py-3">
          <p className="truncate font-bold text-primary">{p.name}</p>
          <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold", p.open ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
            {p.open ? "Open for orders" : "Not taking orders"}
          </span>
        </div>
        <div className="space-y-1.5 px-4 py-3 text-xs">
          <Line label="Your items" value={rs(subtotal)} />
          {c.discount > 0 && <Line label={`First order ${p.firstPct}% off`} value={`- ${rs(c.discount)}`} className="font-medium text-success" />}
          <Line label={p.taxName} value={rs(c.tax)} />
          <Line label="Delivery" value={free ? "Free" : rs(c.deliveryFee)} className={free ? "font-semibold text-success" : undefined} />
          <Line label="Total" value={rs(c.total)} className="border-t border-dashed border-border pt-2 text-sm font-bold" />
          <p className="text-muted-foreground">
            {p.freeAbove === null ? "Delivery is never free." : free ? "Delivery is free on this cart." : `Add ${rs(p.freeAbove - (subtotal - c.discount))} for free delivery.`}
          </p>
          <div className={cn("rounded-lg px-2 py-2.5 text-center font-semibold", ok ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
            {!p.open ? "Ordering closed" : !c.meetsMinOrder ? `Minimum order ${rs(p.minOrder)}` : p.cardPayment ? "Pay by card or cash" : "Place order, pay cash"}
          </div>
          <p className="text-center text-muted-foreground">At the door in about {p.prepMinutes} minutes</p>
        </div>
      </div>
    </PreviewCard>
  );
}

export function ReceiptPreview(p: { name: string; address: string; phone: string; header: string; currency: string; taxName: string; taxRate: number }) {
  const sub = 780;
  const tax = Math.round((sub * p.taxRate) / 100);
  const rs = (n: number) => `${p.currency} ${n.toLocaleString()}`;
  return (
    <PreviewCard title="Printed receipt">
      {/* Receipt paper stays white in both themes. */}
      <div className="rounded-md border border-border bg-white p-4 text-center text-xs leading-relaxed text-black">
        <p className="mb-2 break-words text-base font-bold">{p.name || "Business name"}</p>
        <div className="border-t border-dashed border-black/40 pt-2 text-left">
          <Line label="2 x Example item" value={rs(sub)} />
          <Line label={`${p.taxName} ${p.taxRate}%`} value={rs(tax)} />
          <Line label="Total" value={rs(sub + tax)} className="text-sm font-bold" />
        </div>
        <div className="mt-2 border-t border-dashed border-black/40 pt-2">
          <p className="break-words font-medium">{p.header || "Thank you for visiting!"}</p>
          <p className="break-words">{p.address}</p>
          <p>{p.phone}</p>
        </div>
      </div>
    </PreviewCard>
  );
}

export function CrmPreview({ newDays, vipOrders, atRiskDays, lostDays }: { newDays: string; vipOrders: string; atRiskDays: string; lostDays: string }) {
  const bands = [
    { name: "Active", range: `Up to day ${atRiskDays}`, tone: "bg-success/10 text-success" },
    { name: "At risk", range: `After day ${atRiskDays}`, tone: "bg-warning/10 text-warning" },
    { name: "Lost", range: `After day ${lostDays}`, tone: "bg-destructive/10 text-destructive" },
  ];
  return (
    <PreviewCard title="After the last order">
      {bands.map((b) => (
        <div key={b.name} className={cn("rounded-lg px-3 py-2.5", b.tone)}>
          <p className="text-sm font-semibold">{b.name}</p>
          <p className="text-xs">{b.range}</p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">VIP: {vipOrders} completed orders. New: first {newDays} days.</p>
    </PreviewCard>
  );
}
