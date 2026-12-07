import { describe, expect, it } from "vitest";
import { moveItem } from "@/lib/moveItem";

describe("moveItem", () => {
  it("moves an entry earlier or later without touching the original", () => {
    const list = ["a", "b", "c"];
    expect(moveItem(list, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(list, 1, 1)).toEqual(["a", "c", "b"]);
    expect(list).toEqual(["a", "b", "c"]);
  });

  it("won't move past either end", () => {
    expect(moveItem(["a", "b"], 0, -1)).toBeNull();
    expect(moveItem(["a", "b"], 1, 1)).toBeNull();
    expect(moveItem(["a"], 3, -1)).toBeNull();
  });
});
