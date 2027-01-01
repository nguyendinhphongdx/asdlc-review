export interface OrderRow {
  id: string;
  total: number;
}

export const orderHistory = (orders: OrderRow[]) => orders.map((order) => ({ id: order.id }));
