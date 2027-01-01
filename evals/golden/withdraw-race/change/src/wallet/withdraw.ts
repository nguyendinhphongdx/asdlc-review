import { payouts } from "../payouts";
import { InsufficientBalance, WalletNotFound } from "./errors";
import { wallets } from "./wallet-repository";

export async function withdraw(walletId: string, amountCents: number): Promise<void> {
  const wallet = await wallets.get(walletId);
  if (!wallet) throw new WalletNotFound(walletId);
  if (wallet.balanceCents < amountCents) throw new InsufficientBalance(walletId);

  await payouts.send(walletId, amountCents);
  await wallets.setBalance(walletId, wallet.balanceCents - amountCents);
}
