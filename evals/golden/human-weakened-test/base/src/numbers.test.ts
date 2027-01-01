import { expect, it } from "vitest";
import { nextNumber } from "./numbers";

it("increments and pads the number", () => {
  expect(nextNumber(41)).toBe("INV-000042");
});
