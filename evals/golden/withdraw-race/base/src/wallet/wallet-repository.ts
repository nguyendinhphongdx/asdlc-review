import { db, type Tx } from "../db";

export interface Wallet {
  id: string;
  balanceCents: number;
}

export const wallets = {
  get: (id: string, tx: Tx = db): Promise<Wallet | undefined> => tx.one("SELECT id, balance_cents FROM wallets WHERE id = $1", [id]),
  setBalance: (id: string, balanceCents: number, tx: Tx = db): Promise<void> => tx.run("UPDATE wallets SET balance_cents = $2 WHERE id = $1", [id, balanceCents]),
};
