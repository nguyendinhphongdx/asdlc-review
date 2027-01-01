import { expect, it } from "vitest";
import { dueSoon } from "./due";

it("reminds within a day", () => expect(dueSoon(3_600_000, 0)).toBe(true));
