import { useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { formatBytes } from "@/lib/bytes";
import { CREATOR_ROLE_LABELS } from "@/lib/creators";
import { VIDEO_GRID } from "@/lib/grids";
import { keys } from "@/lib/queryKeys";
import { useVerdict } from "@/hooks/useVerdict";
import { useSelection } from "@/hooks/useSelection";
import { BadMatch } from "@/components/creators/BadMatch";
import { FoundVideo } from "@/components/creators/FoundVideo";
import { SelectionBar } from "@/components/creators/SelectionBar";
import { Button } from "@/components/ui/Button";
import { LoadMore } from "@/components/ui/LoadMore";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import type { CreatorDownload, CreatorVideo } from "@/types";

export type VideoSection = "videos" | "streams" | "aside";

const PAGE = 60;
const COMING: CreatorDownload[] = ["waiting", "queued", "downloading", "done"];
/** Done isn't in the library until its folder has been scanned. */
const FOLLOWED: CreatorDownload[] = ["queued", "downloading", "done"];
const ROLES = [
  { key: "", label: "All" },
  { key: "official", label: CREATOR_ROLE_LABELS.official },
  { key: "clips", label: CREATOR_ROLE_LABELS.clips },
  { key: "guest", label: CREATOR_ROLE_LABELS.guest },
  { key: "about", label: CREATOR_ROLE_LABELS.about },
] as const;
const FILTERS = [
  {
    param: "length",
    label: "Length",
    options: [["", "Any length"], ["short", "Under a minute"], ["medium", "1 to 20 minutes"], ["long", "20 minutes to an hour"], ["hour", "Over an hour"]],
  },
  { param: "days", label: "Posted", options: [["", "Any time"], ["7", "This week"], ["30", "This month"], ["365", "This year"]] },
  { param: "sort", label: "Sort", options: [["", "Newest first"], ["views", "Most viewed"], ["unsure", "Least sure first"]] },
] as const;

const EMPTY: Record<VideoSection, { title: string; description: string }> = {
  videos: { title: "Nothing found yet", description: "Videos show up here as they're found." },
  streams: { title: "No full streams found", description: "Anything three hours or longer lands here." },
  aside: { title: "Nothing set aside", description: "What you ignore goes here, in case you change your mind." },
};

/** What was found, to look through and pick from. Filters live in the address. */
export function CreatorVideos({ creatorId, section, channelTitle }: { creatorId: string; section: VideoSection; channelTitle?: string }) {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const selected = useSelection();
  const [bad, setBad] = useState<CreatorVideo[] | null>(null);
  const good = useVerdict(creatorId);
  const filters: Record<string, string> = { section };
  ["role", "length", "days", "sort", "channel_id"].forEach((name) => {
    const value = params.get(name);
    if (value) filters[name] = value;
  });
  const videos = useInfiniteQuery({
    queryKey: keys.creators.videos(creatorId, filters),
    queryFn: ({ pageParam, signal }) =>
      api.get<CreatorVideo[]>(`/creators/${creatorId}/videos?${new URLSearchParams({ ...filters, page: String(pageParam), per: String(PAGE) }).toString()}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length + 1 : undefined),
    placeholderData: (previous) => previous,
    // While something shown is on its way, follow it.
    refetchInterval: (query) => (query.state.data?.pages.flat().some((video) => !video.video_id && video.download && FOLLOWED.includes(video.download)) ? 10_000 : false),
  });
  const setAside = useMutation({
    mutationFn: ({ ids, ignored }: { ids: string[]; ignored: boolean }) => api.patch(`/creators/${creatorId}/videos`, { ids, ignored }),
    onSuccess: () => refetchAll(),
  });
  const refetchAll = () => {
    selected.clear();
    void queryClient.invalidateQueries({ queryKey: keys.creators.results(creatorId) });
    void queryClient.invalidateQueries({ queryKey: keys.creators.detail(creatorId) });
  };
  const download = useMutation({
    mutationFn: (ids: string[]) => api.post(`/creators/${creatorId}/picks`, { ids }),
    meta: { successMessage: "On the way. Each one shows up in your library as it's downloaded" },
    onSuccess: refetchAll,
  });
  const callOff = useMutation({
    mutationFn: (ids: string[]) => api.post(`/creators/${creatorId}/picks/cancel`, { ids }),
    onSuccess: refetchAll,
  });
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
    selected.clear();
  };
  const cards = videos.data?.pages.flat() ?? [];
  const picked = cards.filter((video) => selected.has(video.id));
  // Not what's here or on its way already.
  const wanted = picked.filter((video) => !video.video_id && !(video.download && COMING.includes(video.download)));
  const coming = picked.filter((video) => video.download === "waiting" || video.download === "queued");
  const filtered = Object.keys(filters).some((name) => !["section", "sort"].includes(name));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {section === "videos" ? <Segmented size="md" segments={ROLES} value={(params.get("role") ?? "") as (typeof ROLES)[number]["key"]} onChange={(role) => set("role", role)} label="What it is" /> : null}
        {FILTERS.map(({ param, label, options }) => (
          <Select key={param} aria-label={label} value={params.get(param) ?? ""} onChange={(event) => set(param, event.target.value)} className="w-auto">
            {options.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </Select>
        ))}
        {params.get("channel_id") ? (
          <Button variant="secondary" onClick={() => set("channel_id", "")}>
            Only {channelTitle ?? "one channel"} ✕
          </Button>
        ) : null}
        {cards.length > 0 ? (
          <Button variant="ghost" className="ml-auto" onClick={() => (selected.ids.size > 0 ? selected.clear() : selected.set(cards.map((video) => video.id)))}>
            {selected.ids.size > 0 ? "Select none" : "Select all shown"}
          </Button>
        ) : null}
      </div>
      {videos.isPending ? (
        <LoadingState />
      ) : videos.isError ? (
        <ErrorState message="Could not load what was found." onRetry={() => void videos.refetch()} />
      ) : cards.length === 0 ? (
        filtered ? <EmptyState title="Nothing matches these filters" /> : <EmptyState {...EMPTY[section]} />
      ) : (
        <>
          <ul className={VIDEO_GRID}>
            {cards.map((video) => (
              <FoundVideo key={video.id} video={video} selected={selected.has(video.id)} onSelect={() => selected.toggle(video.id)} onGood={() => good.mutate({ ids: [video.id], reason: "good" })} onBad={() => setBad([video])} />
            ))}
          </ul>
          <LoadMore hasMore={videos.hasNextPage} loading={videos.isFetchingNextPage} failed={videos.isFetchNextPageError} onLoad={() => void videos.fetchNextPage()} />
        </>
      )}
      {bad ? <BadMatch creatorId={creatorId} ids={bad.map((video) => video.id)} title={bad.length === 1 ? (bad[0]?.title ?? "") : `${bad.length} videos`} onClose={() => setBad(null)} onDone={selected.clear} /> : null}
      <SelectionBar count={selected.ids.size} noun="video" onClear={selected.clear}>
        {wanted.length > 0 ? (
          <Button size="sm" disabled={download.isPending} onClick={() => download.mutate(wanted.map((video) => video.id))}>
            Download, about {formatBytes(wanted.reduce((sum, video) => sum + video.bytes, 0))}
          </Button>
        ) : null}
        {coming.length > 0 ? (
          <Button size="sm" variant="secondary" disabled={callOff.isPending} onClick={() => callOff.mutate(coming.map((video) => video.id))}>
            Cancel download
          </Button>
        ) : null}
        {section === "aside" ? null : (
          <Button size="sm" variant="secondary" onClick={() => setBad(picked)}>
            Bad match
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={setAside.isPending} onClick={() => setAside.mutate({ ids: [...selected.ids], ignored: section !== "aside" })}>
          {section === "aside" ? "Bring back" : "Ignore"}
        </Button>
      </SelectionBar>
    </div>
  );
}
