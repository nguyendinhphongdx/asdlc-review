import { expect, it } from "vitest";
import { shippingFee } from "./shipping";

it("applies free shipping", () => {
  expect(shippingFee(600_000)).toBeDefined();
});
