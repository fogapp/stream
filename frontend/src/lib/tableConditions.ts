import type { FilterField } from "@/fog-ui/fog/table-filter-bar";
import type { Condition } from "@/fog-ui/fog/table-engine";

/** What a field reads from and writes to the URL, as useTableParams keeps it. */
export interface UrlParams {
  get: (key: string) => string | null;
  getAll: (key: string) => string[];
}

export type UrlChanges = Record<string, string | readonly string[] | null>;

/**
 * A filter bar field whose filter the server applies, and how its pills
 * stand for the URL's own names. The URL stays what it was before the
 * strip (`?outcomes=failed&profile_id=…`): the health cards, the
 * optimizer's links and old bookmarks land on the same rows. Every field
 * is a choice the server matches exactly ("is"); several pills on one
 * field are any of them, as the API reads a repeated name.
 */
export interface UrlField {
  field: FilterField<never>;
  /** The URL's values for this field, as condition values. */
  read: (params: UrlParams) => string[];
  /** The URL names for these condition values (null removes one). */
  write: (values: string[], params: UrlParams) => UrlChanges;
}

/** A choice with no "None" (the API has no such filter): only "is" is offered. */
export function choice(key: string, label: string, options: readonly { value: string; label: string }[], more: Partial<FilterField<never>> = {}): FilterField<never> {
  return { key, label, kind: "choice", options, blank: false, ...more };
}

/** A field over a repeated name (`?methods=remux&methods=direct`). */
export function manyOf(field: FilterField<never>, param = field.key): UrlField {
  return { field, read: (params) => params.getAll(param), write: (values) => ({ [param]: values }) };
}

/** A field over a name that holds one value; the newest pill wins. */
export function oneOf(field: FilterField<never>, param = field.key): UrlField {
  return {
    field,
    read: (params) => {
      const value = params.get(param);
      return value ? [value] : [];
    },
    write: (values) => ({ [param]: values.at(-1) ?? null }),
  };
}

/** A pill's id from what it says, so the same URL draws the same pills (and an open pill stays open). */
function idOf(field: string, value: string): number {
  let hash = 0;
  for (const char of `${field}\u0000${value}`) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return Math.abs(hash) + 1;
}

/** The URL's filters as the strip's pills, in the fields' order. */
export function conditionsFromUrl(fields: readonly UrlField[], params: UrlParams): Condition[] {
  return fields.flatMap(({ field, read }) =>
    [...new Set(read(params))].map((value) => ({ id: idOf(field.key, value), field: field.key, operator: "equals" as const, value })),
  );
}

/** The pills as the URL's names: every field's names, so a removed pill clears its own. */
export function urlFromConditions(fields: readonly UrlField[], conditions: readonly Condition[], params: UrlParams): UrlChanges {
  const changes: UrlChanges = {};
  for (const { field, write } of fields) {
    const values = [...new Set(conditions.filter((c) => c.field === field.key && c.operator === "equals" && c.value !== "").map((c) => c.value))];
    Object.assign(changes, write(values, params));
  }
  return changes;
}
