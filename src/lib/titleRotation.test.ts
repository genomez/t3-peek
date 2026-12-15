import { expect, it } from "vitest";
import { rotationOrder, threadKey } from "./titleRotation";

it("preserves the rotation through repeated snapshot swaps", () => {
  const order = ["a", "b", "c"];
  expect(rotationOrder(order, ["b", "a", "c"])).toBe(order);
  expect(rotationOrder(order, ["c", "b", "a"])).toBe(order);
});

it("drops departed threads and appends newcomers", () => {
  expect(rotationOrder(["a", "b", "c"], ["d", "c", "a"])).toEqual(["a", "c", "d"]);
  expect(rotationOrder(["a"], [])).toEqual([]);
});

it("distinguishes identical thread IDs on different hosts", () => {
  const key = (environmentId: string) => threadKey({ environmentId, threadId: "same" });
  expect(key("local")).not.toBe(key("remote"));
});
