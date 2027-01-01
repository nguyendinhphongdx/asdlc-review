import { formatVnd } from "../shared/money";

export const cartSummary = (items: { price: number; quantity: number }[]): string =>
  formatVnd(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
