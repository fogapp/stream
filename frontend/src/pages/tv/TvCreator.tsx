import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { CREATOR_ROLE_LABELS } from "@/lib/creators";
import { creatorFeedQuery, creatorFeedVideosQuery } from "@/lib/queries";
import { cn } from "@/lib/cn";
import { TvCard } from "@/components/tv/TvCard";
import { TvQueryState } from "@/components/tv/TvQueryState";
import { TvShell } from "@/components/tv/TvShell";
import { LoadMore } from "@/components/ui/LoadMore";
import { CREATOR_ROLES, type CreatorRole } from "@/types";

/** One creator on the TV (PROPOSAL §5.6): their videos from every channel, newest first. */
export function TvCreator() {
  const { id = "" } = useParams();
  const [role, setRole] = useState<CreatorRole | "">("");
  const creator = useQuery(creatorFeedQuery(id));
  const videos = useInfiniteQuery({ ...creatorFeedVideosQuery(id, { role, unwatched: false }), placeholderData: (previous) => previous });
  const failed = creator.isError || videos.isError;
  const both = {
    isPending: creator.isPending || videos.isPending,
    isError: failed,
    data: creator.data && videos.data ? { who: creator.data, list: videos.data.pages.flat() } : undefined,
    refetch: () => Promise.all([creator.isError ? creator.refetch() : null, videos.isError ? videos.refetch() : null]),
  };
  return (
    <TvShell ready={Boolean(both.data) || failed}>
      <div className="space-y-8 px-12 pt-8">
        <TvQueryState query={both} errorMessage="This creator didn't load.">
          {({ who, list }) => {
            const roles = CREATOR_ROLES.filter((each) => (who.roles[each] ?? 0) > 0);
            return (
              <>
                <h1 className="text-3xl font-bold">{who.name}</h1>
                {roles.length > 1 ? (
                  <div role="group" aria-label="What it is" className="flex flex-wrap gap-4">
                    {(["", ...roles] as const).map((each) => (
                      <button
                        key={each}
                        type="button"
                        data-tv
                        aria-pressed={role === each}
                        onClick={() => setRole(each)}
                        className={cn("rounded-full px-6 py-2 text-xl", role === each ? "bg-primary text-primary-foreground" : "bg-surface-raised")}
                      >
                        {each === "" ? "Everything" : CREATOR_ROLE_LABELS[each]}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-6">
                  {list.map((video) => (
                    <TvCard key={video.id} wide to={`/watch/video/${video.id}`} image={video.images.thumb} title={video.title} detail={video.channel?.title} progress={video.progress} />
                  ))}
                </div>
                <LoadMore
                  hasMore={videos.hasNextPage}
                  loading={videos.isFetchingNextPage}
                  failed={videos.isFetchNextPageError}
                  onLoad={() => void videos.fetchNextPage()}
                />
              </>
            );
          }}
        </TvQueryState>
      </div>
    </TvShell>
  );
}
