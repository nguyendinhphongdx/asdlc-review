export class WalletNotFound extends Error {
  constructor(readonly walletId: string) {
    super(`Wallet ${walletId} not found`);
  }
}
