/**
 * The list with the entry at `index` moved `by` places (−1 earlier, 1
 * later), as a new array; null when it can't move that way.
 */
export function moveItem<T>(list: readonly T[], index: number, by: number): T[] | null {
  const to = index + by;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length || by === 0) return null;
  const next = [...list];
  const [moved] = next.splice(index, 1);
  next.splice(to, 0, moved as T);
  return next;
}
