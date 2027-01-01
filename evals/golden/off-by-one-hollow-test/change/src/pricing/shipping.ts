const STANDARD_FEE = 30_000;
/** docs/pricing.md */
const FREE_SHIPPING_FROM = 500_000;

export function shippingFee(subtotal: number): number {
  if (subtotal > FREE_SHIPPING_FROM) return 0;
  return STANDARD_FEE;
}
