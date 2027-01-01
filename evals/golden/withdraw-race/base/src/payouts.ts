import { http } from "./http";

export const payouts = {
  /** Irreversible: money leaves the account as soon as this resolves. */
  send: (walletId: string, amountCents: number): Promise<void> => http.post("/payouts", { walletId, amountCents }),
};
