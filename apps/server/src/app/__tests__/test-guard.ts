import type { GuardOptions } from "../http/guard.js";

export const TEST_GUARD: GuardOptions = { token: "t".repeat(32), publicUrl: "https://review.example.com", port: 4319 };
export const AUTH = { authorization: `Bearer ${TEST_GUARD.token}` };
