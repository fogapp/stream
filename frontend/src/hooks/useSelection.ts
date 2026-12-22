import { useState } from "react";

/** Which rows of a list are ticked. */
export function useSelection() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  return {
    ids,
    has: (id: string) => ids.has(id),
    toggle: (id: string) =>
      setIds((was) => {
        const next = new Set(was);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    set: (all: string[]) => setIds(new Set(all)),
    clear: () => setIds(new Set()),
  };
}
