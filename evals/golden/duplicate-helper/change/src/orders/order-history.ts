export interface OrderRow {
  id: string;
  total: number;
}

function toVndString(amount: number): string {
  const digits = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${digits} ₫`;
}

export const orderHistory = (orders: OrderRow[]) =>
  orders.map((order) => ({ id: order.id, total: toVndString(order.total) }));
