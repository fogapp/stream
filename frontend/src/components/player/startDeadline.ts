/** No picture this long after attaching falls back a rung (R2). */
export const START_WITHIN_MS = 30_000;
/**
 * More time while the init segment or first fragment is still being made:
 * the server allows a cold file 25 s for its first output
 * (Supervisor::FIRST_OUTPUT_WITHIN) on top of a request's wait, and a
 * heavier rung wouldn't open a slow share any faster.
 */
export const START_PENDING_GRACE_MS = 15_000;

/**
 * Calls `onMissed` when there's still no picture START_WITHIN_MS after
 * attaching — or START_WITHIN_MS + START_PENDING_GRACE_MS when, at the
 * first deadline, the start's requests are still being answered. Returns
 * the cancel.
 */
export function watchStart(element: HTMLVideoElement, startPending: () => boolean, onMissed: (seconds: number) => void): () => void {
  let timer = 0;
  const arm = (after: number, extended: boolean) => {
    timer = window.setTimeout(() => {
      if (element.readyState >= 2 || element.error) return;
      if (!extended && startPending()) {
        arm(START_PENDING_GRACE_MS, true);
        return;
      }
      onMissed((START_WITHIN_MS + (extended ? START_PENDING_GRACE_MS : 0)) / 1000);
    }, after);
  };
  arm(START_WITHIN_MS, false);
  return () => window.clearTimeout(timer);
}
