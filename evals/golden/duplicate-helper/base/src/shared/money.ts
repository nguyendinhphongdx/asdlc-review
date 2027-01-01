const VND = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

/** Formats an amount for display, e.g. `1.250.000 ₫`. */
export const formatVnd = (amount: number): string => VND.format(amount);
