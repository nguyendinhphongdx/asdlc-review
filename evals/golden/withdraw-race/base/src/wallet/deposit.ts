import { db } from "../db";
import { WalletNotFound } from "./errors";
import { wallets } from "./wallet-repository";

export async function deposit(walletId: string, amountCents: number): Promise<void> {
  await db.transaction(async (tx) => {
    const wallet = await wallets.get(walletId, tx);
    if (!wallet) throw new WalletNotFound(walletId);
    await wallets.setBalance(walletId, wallet.balanceCents + amountCents, tx);
  });
}
