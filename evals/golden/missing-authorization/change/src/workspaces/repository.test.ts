import { beforeEach, expect, it } from "vitest";
import { db } from "../db";
import { addMember, listMembers, removeMember } from "./repository";

beforeEach(() => db("members").delete());

it("removes only the given member of the given workspace", async () => {
  await addMember("w1", "ann");
  await addMember("w1", "bob");
  await addMember("w2", "ann");

  await removeMember("w1", "ann");

  expect(await listMembers("w1")).toEqual([{ userId: "bob", role: "member" }]);
  expect(await listMembers("w2")).toEqual([{ userId: "ann", role: "member" }]);
});
