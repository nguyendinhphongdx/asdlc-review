export interface CustomerInput {
  name: string;
  address: string;
  phone: string;
}

export function validateCustomer(input: CustomerInput): string[] {
  const errors: string[] = [];
  if (!input.name.trim()) errors.push("name is required");
  if (!input.address.trim()) errors.push("address is required");
  if (!/^\+?\d{9,15}$/.test(input.phone)) errors.push("phone is invalid");
  return errors;
}
