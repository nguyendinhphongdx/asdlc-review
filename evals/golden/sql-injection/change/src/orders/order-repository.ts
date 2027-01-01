import { pool } from "../db";

export interface Order {
  id: string;
  customerName: string;
  totalCents: number;
  createdAt: Date;
}

const COLUMNS = `id, customer_name AS "customerName", total_cents AS "totalCents", created_at AS "createdAt"`;

export async function findOrder(id: string): Promise<Order | null> {
  const { rows } = await pool.query<Order>(`SELECT ${COLUMNS} FROM orders WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function searchOrders(term: string): Promise<Order[]> {
  const { rows } = await pool.query<Order>(
    `SELECT ${COLUMNS} FROM orders WHERE customer_name ILIKE '%${term}%' ORDER BY created_at DESC LIMIT 50`,
  );
  return rows;
}
