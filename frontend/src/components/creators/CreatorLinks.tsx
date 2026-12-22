import { CREATOR_PLATFORM_LABELS } from "@/lib/creators";
import type { CreatorFact } from "@/types";

/** Everywhere else they are, one press away. */
export function CreatorLinks({ links }: { links: CreatorFact[] }) {
  const shown = links.filter((link) => !link.hidden && link.url);
  if (shown.length === 0) return null;
  const seen = new Map<string, number>();
  shown.forEach((link) => seen.set(link.platform ?? "", (seen.get(link.platform ?? "") ?? 0) + 1));
  return (
    <ul className="flex flex-wrap gap-2">
      {shown.map((link) => {
        const label = link.platform ? CREATOR_PLATFORM_LABELS[link.platform] : link.value;
        return (
          <li key={link.id}>
            <a
              href={link.url ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              title={link.value}
              className="inline-flex h-7 items-center rounded-full border border-border bg-surface px-3 text-xs text-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {/* Two subreddits, or two wikis, need telling apart. */}
              {(seen.get(link.platform ?? "") ?? 0) > 1 ? `${label}: ${link.value}` : label}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
