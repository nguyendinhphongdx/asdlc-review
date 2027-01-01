export interface CustomerInput {
  name: string;
  address: string;
}

export function validateCustomer(input: CustomerInput): string[] {
  const errors: string[] = [];
  if (!input.name.trim()) errors.push("name is required");
  if (!input.address.trim()) errors.push("address is required");
  return errors;
}
