import { expect, it } from "vitest";
import { productQuery } from "./product-query";

it("sorts by an allowed column and direction", () => {
  expect(productQuery("price", "desc")).toBe("SELECT id, name, price FROM products ORDER BY price DESC");
});

it("falls back to name ascending for unknown input", () => {
  expect(productQuery("price; DROP TABLE products", "desc")).toBe("SELECT id, name, price FROM products ORDER BY name ASC");
  expect(productQuery("name", "sideways")).toBe("SELECT id, name, price FROM products ORDER BY name ASC");
});
