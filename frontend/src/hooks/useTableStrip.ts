import { useEffect, useMemo, useState } from "react";
import type { TableFilterBarProps } from "@/fog-ui/fog/table-filter-bar";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { TableParams } from "@/hooks/useTableParams";
import { conditionsFromUrl, urlFromConditions, type UrlField } from "@/lib/tableConditions";

/**
 * A server-side table's strip: its pills read from and written to the URL
 * through `fields`, and a search that goes out once typing pauses (`q`).
 * Hand the result to fog-ui's TableFilterBar.
 */
export function useTableStrip(
  table: TableParams,
  fields: readonly UrlField[],
  placeholder = "Search titles and files…",
): Pick<TableFilterBarProps<never>, "fields" | "conditions" | "onConditionsChange" | "search"> {
  const q = table.get("q") ?? "";
  const [text, setText] = useState(q);
  const debounced = useDebouncedValue(text, 300);

  // Follow the URL when it changes underneath (a health card, Back).
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (debounced.trim() !== q) table.set({ q: debounced.trim() || null });
    // The table is a fresh object each render; the debounced text is what moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const conditions = useMemo(() => conditionsFromUrl(fields, table), [fields, table]);
  return {
    fields: fields.map((each) => each.field),
    conditions,
    onConditionsChange: (next) => table.set(urlFromConditions(fields, next, table)),
    search: { value: text, onChange: setText, placeholder },
  };
}
