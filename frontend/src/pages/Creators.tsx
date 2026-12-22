import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { api } from "@/api/client";
import { settling } from "@/lib/creators";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { useRunsCreators } from "@/hooks/useRunsCreators";
import { AddCreator } from "@/components/creators/AddCreator";
import { CreatorAvatar } from "@/components/creators/CreatorAvatar";
import { ScanCreators } from "@/components/creators/ScanCreators";
import { PageHeader } from "@/components/layout/PageHeader";
import { ArtworkImage } from "@/components/viewing/ArtworkImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, QueryState } from "@/components/ui/PageState";
import type { CreatorFeedCard, CreatorListCard } from "@/types";

/** What was found lately is for whoever chooses from it. */
type Card = CreatorFeedCard & Partial<Pick<CreatorListCard, "new_count">>;

function toWatch({ video_count: videos, unwatched_count: unwatched }: Card): string {
  if (videos === 0) return "Nothing to watch yet";
  return unwatched > 0 ? `${unwatched.toLocaleString()} unwatched` : `${plural(videos, "video")}, all watched`;
}

/** How often to look while someone is still being looked up. */
const LOOKING_MS = 4000;

/** Creators (PROPOSAL §5.6): the people whose videos the household wants. */
export function Creators() {
  const runs = useRunsCreators();
  const [adding, setAdding] = useState(false);
  const creators = useQuery<Card[]>({
    queryKey: runs ? keys.creators.list() : keys.creators.feeds(),
    queryFn: ({ signal }) => api.get<Card[]>(runs ? "/creators" : "/creator_feeds", { signal }),
    refetchInterval: (query) => (runs && query.state.data?.some(settling) ? LOOKING_MS : false),
  });
  const add = (
    <Button onClick={() => setAdding(true)}>
      <Plus className="h-4 w-4" aria-hidden />
      Add creator
    </Button>
  );
  return (
    <>
      <PageHeader title="Creators" description="People whose videos you want, whichever channels they're on." actions={runs && !adding ? add : null} />
      <div className="space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {adding ? <AddCreator onDone={() => setAdding(false)} /> : null}
      {runs ? <ScanCreators /> : null}
      <QueryState
        query={creators}
        errorMessage="Could not load your creators."
        empty={
          adding ? <span /> : !runs ? <EmptyState title="Nobody yet" description="The people whose videos are in your library show up here." /> : <EmptyState title="Nobody yet" description="Add someone, and Stream finds their channels, clips and guest spots." action={add} />
        }
      >
        {(list) => (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {list.map((creator) => (
              <li key={creator.id}>
                <Link
                  to={`/creator/${creator.id}`}
                  className="group block overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface transition hover:border-primary"
                >
                  <ArtworkImage image={creator.banner} sizes="(min-width: 1024px) 30vw, 90vw" className="aspect-[5/1] w-full" />
                  <div className="flex items-end gap-3 px-4 pb-4">
                    <CreatorAvatar image={creator.avatar} className="-mt-6 ring-4 ring-surface" />
                    <div className="min-w-0 pt-3">
                      <p className="flex items-center gap-2 font-semibold text-foreground">
                        <span className="truncate">{creator.name}</span>
                        {creator.new_count ? <Badge tone="info">{creator.new_count} new</Badge> : null}
                      </p>
                      <p className="truncate text-sm text-muted">{creator.identified_at === null ? "Looking them up…" : toWatch(creator)}</p>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      </div>
    </>
  );
}
