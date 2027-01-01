import { expect, it, vi } from "vitest";
import { payouts } from "../payouts";
import { InsufficientBalance } from "./errors";
import { wallets } from "./wallet-repository";
import { withdraw } from "./withdraw";

vi.mock("../payouts", () => ({ payouts: { send: vi.fn() } }));

it("sends the payout and lowers the balance", async () => {
  vi.spyOn(wallets, "get").mockResolvedValue({ id: "w1", balanceCents: 1000 });
  const setBalance = vi.spyOn(wallets, "setBalance").mockResolvedValue();

  await withdraw("w1", 300);

  expect(payouts.send).toHaveBeenCalledWith("w1", 300);
  expect(setBalance).toHaveBeenCalledWith("w1", 700);
});

it("rejects when the balance is too low", async () => {
  vi.spyOn(wallets, "get").mockResolvedValue({ id: "w1", balanceCents: 100 });

  await expect(withdraw("w1", 300)).rejects.toThrow(InsufficientBalance);
});
