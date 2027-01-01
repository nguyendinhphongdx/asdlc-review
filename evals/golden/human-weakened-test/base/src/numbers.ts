export const nextNumber = (last: number): string => `INV-${String(last + 1).padStart(6, "0")}`;
