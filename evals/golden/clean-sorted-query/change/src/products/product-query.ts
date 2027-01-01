const COLUMNS = new Map([["price", "price"], ["name", "name"]]);
const DIRECTIONS = new Map([["asc", "ASC"], ["desc", "DESC"]]);

/** Identifiers cannot be bound parameters, so only values from the fixed maps above reach the SQL text. */
export function productQuery(sort = "name", dir = "asc"): string {
  const column = COLUMNS.get(sort) ?? "name";
  const direction = COLUMNS.has(sort) ? (DIRECTIONS.get(dir) ?? "ASC") : "ASC";
  return `SELECT id, name, price FROM products ORDER BY ${column} ${direction}`;
}
