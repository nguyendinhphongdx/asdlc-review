import { expect, it } from "vitest";
import { overdueTasks } from "./overdue";

const task = (id: string, dueAt: number, done = false) => ({ id, dueAt, done });

it("keeps only unfinished tasks past their due time", () => {
  expect(overdueTasks([task("a", 1), task("b", 1, true), task("c", 9)], 5)).toEqual([task("a", 1)]);
});
