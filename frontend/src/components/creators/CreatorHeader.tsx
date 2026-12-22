import { useState, type ReactNode } from "react";
import { CreatorAvatar } from "@/components/creators/CreatorAvatar";
import { CreatorLinks } from "@/components/creators/CreatorLinks";
import { ArtworkImage } from "@/components/viewing/ArtworkImage";
import { Button } from "@/components/ui/Button";
import type { CreatorCard, CreatorFact } from "@/types";

/** Who they are, over the page's own body. */
export function CreatorHeader({
  creator,
  links,
  actions,
  children,
}: {
  creator: CreatorCard & { bio: string | null; bio_source_url: string | null };
  links: CreatorFact[];
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <ArtworkImage image={creator.banner} sizes="100vw" eager className="aspect-[4/1] w-full lg:aspect-[7/1]" />
      <div className="space-y-8 px-4 pb-10 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <CreatorAvatar image={creator.avatar} sizes="7rem" eager className="relative -mt-10 h-24 w-24 ring-4 ring-background sm:h-28 sm:w-28" />
          <div className="min-w-0 flex-1 space-y-1 sm:pt-4">
            <h1 className="text-2xl font-semibold text-foreground">{creator.name}</h1>
            {creator.real_name ? <p className="text-sm text-muted">{creator.real_name}</p> : null}
            {creator.identified_at === null ? <p className="text-sm text-muted">Looking them up. This takes about half a minute.</p> : null}
            {creator.bio ? <Bio text={creator.bio} source={creator.bio_source_url} /> : null}
            <div className="pt-2">
              <CreatorLinks links={links} />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:pt-4">{actions}</div>
        </header>
        {children}
      </div>
    </div>
  );
}

/** Long enough to need folding. */
const LONG = 320;

function Bio({ text, source }: { text: string; source: string | null }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG;
  return (
    <div className="max-w-3xl pt-1 text-sm text-foreground">
      <p className={long && !all ? "line-clamp-3 whitespace-pre-line" : "whitespace-pre-line"}>{text}</p>
      <p className="mt-1 flex items-center gap-3 text-xs text-muted">
        {long ? (
          <Button variant="ghost" size="sm" className="-ml-2 h-6 px-2 text-xs" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Less" : "More"}
          </Button>
        ) : null}
        {source ? (
          <a href={source} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
            From {new URL(source).hostname.replace(/^www\./, "")}
          </a>
        ) : null}
      </p>
    </div>
  );
}
