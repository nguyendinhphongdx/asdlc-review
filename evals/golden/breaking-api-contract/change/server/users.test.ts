import { expect, it } from "vitest";
import { listUsers } from "./users";

const users = ["a", "b", "c"].map((id) => ({ id, name: id }));

it("returns one page and the overall count", () => {
  expect(listUsers(users, 1, 1)).toEqual({ items: [{ id: "b", name: "b" }], totalCount: 3 });
});
