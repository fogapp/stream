import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ThumbsDown } from "lucide-react";
import { CREATOR_ROLE_LABELS } from "@/lib/creators";
import { VIDEO_GRID } from "@/lib/grids";
import { creatorFeedQuery, creatorFeedVideosQuery } from "@/lib/queries";
import { useRunsCreators } from "@/hooks/useRunsCreators";
import { BadMatch } from "@/components/creators/BadMatch";
import { VideoTile } from "@/components/viewing/VideoTile";
import { ActionMenuItem, ActionMenuSeparator } from "@/components/ui/ActionMenu";
import { LoadMore } from "@/components/ui/LoadMore";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";
import { Segmented } from "@/components/ui/Segmented";
import { CREATOR_ROLES, type CreatorFeedVideo, type CreatorRole } from "@/types";

const WATCHED = [
  { key: "", label: "All" },
  { key: "unwatched", label: "Unwatched" },
] as const;

/** Their videos in the library, from every channel, newest first. Filters live in the address. */
export function WatchCreator({ creatorId, name }: { creatorId: string; name: string }) {
  const [params, setParams] = useSearchParams();
  const runs = useRunsCreators();
  const [bad, setBad] = useState<CreatorFeedVideo | null>(null);
  const role = CREATOR_ROLES.find((each) => each === params.get("role")) ?? "";
  const unwatched = params.get("filter") === "unwatched";
  const feed = useQuery(creatorFeedQuery(creatorId));
  const videos = useInfiniteQuery(creatorFeedVideosQuery(creatorId, { role, unwatched }));
  const set = (param: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(param, value);
    else next.delete(param);
    setParams(next, { replace: true });
  };
  const present = CREATOR_ROLES.filter((each) => (feed.data?.roles[each] ?? 0) > 0);
  const roles: { key: CreatorRole | ""; label: string }[] = [
    { key: "", label: "Everything" },
    ...present.map((each) => ({ key: each, label: `${CREATOR_ROLE_LABELS[each]} ${(feed.data?.roles[each] ?? 0).toLocaleString()}` })),
  ];
  const cards = videos.data?.pages.flat() ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {present.length > 1 || role ? <Segmented size="md" segments={roles} value={role} onChange={(key) => set("role", key)} label="What it is" /> : null}
        <Segmented size="md" segments={WATCHED} value={unwatched ? "unwatched" : ""} onChange={(key) => set("filter", key)} label="Watched or not" />
      </div>
      {videos.isPending ? (
        <LoadingState />
      ) : videos.isError ? (
        <ErrorState message="Could not load their videos." onRetry={() => void videos.refetch()} />
      ) : cards.length === 0 ? (
        role || unwatched ? (
          <EmptyState title={unwatched ? "You've seen all of these" : "Nothing matches these filters"} />
        ) : (
          <EmptyState title="Nothing to watch yet" description={`${name}'s videos show up here as they're downloaded.`} />
        )
      ) : (
        <>
          <div className={VIDEO_GRID}>
            {cards.map((video) => (
              <VideoTile
                key={video.id}
                video={video}
                moreActions={
                  runs
                    ? (close) => (
                        <>
                          <ActionMenuSeparator />
                          <ActionMenuItem
                            icon={<ThumbsDown className="h-4 w-4" aria-hidden />}
                            onSelect={() => {
                              close();
                              setBad(video);
                            }}
                          >
                            Bad match…
                          </ActionMenuItem>
                        </>
                      )
                    : undefined
                }
              />
            ))}
          </div>
          <LoadMore hasMore={videos.hasNextPage} loading={videos.isFetchingNextPage} failed={videos.isFetchNextPageError} onLoad={() => void videos.fetchNextPage()} />
        </>
      )}
      {bad ? <BadMatch creatorId={creatorId} ids={[bad.found_id]} title={bad.title} onClose={() => setBad(null)} /> : null}
    </div>
  );
}
