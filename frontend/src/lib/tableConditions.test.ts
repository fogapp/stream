import { describe, expect, it } from "vitest";
import { choice, conditionsFromUrl, manyOf, oneOf, urlFromConditions } from "./tableConditions";

const FIELDS = [
  manyOf(choice("methods", "Played as", [{ value: "direct", label: "Direct" }, { value: "remux", label: "Remux" }])),
  oneOf(choice("device_id", "Device", [])),
];

function url(search: string) {
  const params = new URLSearchParams(search);
  return { get: (key: string) => params.get(key), getAll: (key: string) => params.getAll(key) };
}

describe("tableConditions", () => {
  it("draws a pill per value in the URL, with the same ids each time", () => {
    const conditions = conditionsFromUrl(FIELDS, url("methods=remux&methods=direct&device_id=d1&tab=sessions"));
    expect(conditions.map((c) => [c.field, c.operator, c.value])).toEqual([
      ["methods", "equals", "remux"],
      ["methods", "equals", "direct"],
      ["device_id", "equals", "d1"],
    ]);
    expect(conditionsFromUrl(FIELDS, url("methods=remux&methods=direct&device_id=d1")).map((c) => c.id)).toEqual(conditions.map((c) => c.id));
  });

  it("writes pills back as the URL's names, clearing a field with none and keeping one value where the API takes one", () => {
    const params = url("methods=remux&device_id=d1");
    const conditions = [
      { id: 1, field: "methods", operator: "equals" as const, value: "direct" },
      { id: 2, field: "device_id", operator: "equals" as const, value: "d1" },
      { id: 3, field: "device_id", operator: "equals" as const, value: "d2" },
    ];
    expect(urlFromConditions(FIELDS, conditions, params)).toEqual({ methods: ["direct"], device_id: "d2" });
    expect(urlFromConditions(FIELDS, [], params)).toEqual({ methods: [], device_id: null });
  });
});
