import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { prefetchTitle } from "@/lib/queries";

/**
 * How long a pointer rests on, or focus stays on, a card before its page is
 * asked for: long enough that sweeping across a row, or a remote moving
 * focus along it, asks for nothing; short against the time it takes to
 * press.
 */
export const PREFETCH_INTENT_MS = 120;

/**
 * Handlers for a card that opens a title's page: on hover or focus that
 * stays, the page's data is fetched ahead (`prefetchTitle`), so it opens
 * from cache.
 */
export function useTitlePrefetch(kind: "movie" | "show", id: string, season?: number | null) {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const intend = () => {
    cancel();
    timer.current = setTimeout(() => {
      timer.current = null;
      void prefetchTitle(queryClient, kind, id, season);
    }, PREFETCH_INTENT_MS);
  };
  useEffect(() => cancel, []);
  return { onPointerEnter: intend, onPointerLeave: cancel, onFocus: intend, onBlur: cancel };
}
