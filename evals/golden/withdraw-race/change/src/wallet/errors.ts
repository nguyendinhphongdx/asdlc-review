export class WalletNotFound extends Error {
  constructor(readonly walletId: string) {
    super(`Wallet ${walletId} not found`);
  }
}

export class InsufficientBalance extends Error {
  constructor(readonly walletId: string) {
    super(`Wallet ${walletId} has insufficient balance`);
  }
}
