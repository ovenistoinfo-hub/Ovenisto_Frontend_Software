/** Example delivery cart for the Settings → Website preview. Same rules as backend website.pricing.ts. */
export function previewCart(o: {
  subtotal: number; taxRate: number; fee: number; freeAbove: number | null; minOrder: number; firstPct: number;
}) {
  const discount = o.firstPct > 0 ? Math.round((o.subtotal * o.firstPct) / 100) : 0;
  const taxable = o.subtotal - discount;
  const tax = Math.round((taxable * o.taxRate) / 100);
  // Free delivery is judged after the discount; the minimum order before it.
  const deliveryFee = o.freeAbove !== null && taxable >= o.freeAbove ? 0 : o.fee;
  return { discount, tax, deliveryFee, total: taxable + tax + deliveryFee, meetsMinOrder: o.subtotal >= o.minOrder };
}
