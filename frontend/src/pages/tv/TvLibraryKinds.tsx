import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { TvCard } from "@/components/tv/TvCard";
import { TvShell } from "@/components/tv/TvShell";
import { TvQueryState } from "@/components/tv/TvQueryState";
import { LoadMore } from "@/components/ui/LoadMore";
import { TV_PAGE } from "@/lib/tv";
import type { ChannelCard, ChannelDetail, ClipCard, Library, VideoCard } from "@/types";
import { liveStreamsQuery } from "@/lib/queries";

/** A channels library on the TV: every channel, newest uploads first. */
export function TvChannels({ library }: { library: Library }) {
  const channels = useQuery({
    queryKey: keys.channels.list({ library_id: library.id }),
    queryFn: ({ signal }) => api.get<ChannelCard[]>(`/channels?library_id=${library.id}`, { signal }),
  });
  return (
    <TvShell ready={Boolean(channels.data) || channels.isError}>
      <div className="space-y-8 px-12 pt-8">
        <h1 className="text-3xl font-bold">{library.name}</h1>
        <TvQueryState
          query={channels}
          errorMessage="The channels didn't load."
          empty={{ title: "No channels yet", description: "Channels appear here once they're added and their videos fetched." }}
        >
          {(list) => (
            <div className="flex flex-wrap gap-6">
              {list.map((channel) => (
                <TvCard
                  key={channel.id}
                  wide
                  to={`/tv/channel/${channel.id}`}
                  image={channel.banner ?? channel.avatar}
                  title={channel.title}
                  detail={channel.unwatched_count ? `${channel.unwatched_count} unwatched` : `${channel.video_count} videos`}
                />
              ))}
            </div>
          )}
        </TvQueryState>
      </div>
    </TvShell>
  );
}

/** One channel on the TV: its videos, newest first. */
export function TvChannel() {
  const { id = "" } = useParams();
  const channel = useQuery({ queryKey: keys.channels.detail(id), queryFn: ({ signal }) => api.get<ChannelDetail>(`/channels/${id}?videos=false`, { signal }) });
  const videos = useInfiniteQuery({
    queryKey: keys.channels.videos(id, { sort: "newest", unwatched: false }),
    queryFn: ({ pageParam, signal }) => api.get<VideoCard[]>(`/channels/${id}/videos?sort=newest&page=${pageParam}&per=${TV_PAGE}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.length === TV_PAGE ? pages.length + 1 : undefined),
  });
  const failed = channel.isError || videos.isError;
  const both = {
    isPending: channel.isPending || videos.isPending,
    isError: failed,
    data: channel.data && videos.data ? { detail: channel.data, list: videos.data.pages.flat() } : undefined,
    refetch: () => Promise.all([channel.isError ? channel.refetch() : null, videos.isError ? videos.refetch() : null]),
  };
  return (
    <TvShell ready={Boolean(both.data) || failed}>
      <div className="space-y-8 px-12 pt-8">
        <TvQueryState query={both} errorMessage="This channel didn't load.">
          {({ detail, list }) => (
            <>
              <h1 className="text-3xl font-bold">{detail.title}</h1>
              <div className="flex flex-wrap gap-6">
                {list.map((video) => (
                  <TvCard key={video.id} wide to={`/watch/video/${video.id}`} image={video.images.thumb} title={video.title} progress={video.progress} />
                ))}
              </div>
              <LoadMore
                hasMore={videos.hasNextPage}
                loading={videos.isFetchingNextPage}
                failed={videos.isFetchNextPageError}
                onLoad={() => void videos.fetchNextPage()}
              />
            </>
          )}
        </TvQueryState>
      </div>
    </TvShell>
  );
}

/** A home-videos library on the TV: the clips, newest first, a page at a time. */
export function TvHomeVideos({ library }: { library: Library }) {
  const clips = useInfiniteQuery({
    queryKey: keys.clips.list({ library_id: library.id }),
    queryFn: ({ pageParam, signal }) =>
      api.get<{ clips: ClipCard[]; more: boolean }>(`/clips?library_id=${library.id}${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ""}`, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => (page.more ? (page.clips.at(-1)?.captured_at ?? null) : null),
  });
  const all = clips.data?.pages.flatMap((page) => page.clips) ?? [];
  return (
    <TvShell ready={Boolean(clips.data) || clips.isError}>
      <div className="space-y-8 px-12 pt-8">
        <h1 className="text-3xl font-bold">{library.name}</h1>
        <TvQueryState query={clips} errorMessage="The videos didn't load." empty={{ title: "No home videos yet" }} isEmpty={() => all.length === 0}>
          {() => (
            <>
              <div className="flex flex-wrap gap-6">
                {all.map((clip) => (
                  <TvCard
                    key={clip.id}
                    wide
                    to={`/watch/clip/${clip.id}`}
                    image={clip.images.thumb}
                    title={clip.title}
                    detail={[new Date(clip.captured_at).toLocaleDateString(), clip.city].filter(Boolean).join(" · ")}
                    progress={clip.progress}
                  />
                ))}
              </div>
              {clips.hasNextPage ? (
                <button type="button" data-tv onClick={() => void clips.fetchNextPage()} className="rounded-[var(--radius-card)] bg-surface-raised px-6 py-3 text-xl">
                  {clips.isFetchingNextPage ? "Loading…" : "More"}
                </button>
              ) : null}
            </>
          )}
        </TvQueryState>
      </div>
    </TvShell>
  );
}

/** A live library on the TV (PROPOSAL §7.8): each camera and web stream, its latest picture. */
export function TvLiveStreams({ library }: { library: Library }) {
  const streams = useQuery(liveStreamsQuery(library.id));
  return (
    <TvShell ready={Boolean(streams.data) || streams.isError}>
      <div className="space-y-8 px-12 pt-8">
        <h1 className="text-3xl font-bold">{library.name}</h1>
        <TvQueryState query={streams} errorMessage="The streams didn't load." empty={{ title: "No streams yet" }}>
          {(list) => (
            <div className="flex flex-wrap gap-6">
              {list.map((stream) => (
                <TvCard
                  key={stream.id}
                  wide
                  to={`/stream/${stream.id}`}
                  image={stream.still_url ? { src: stream.still_url, srcset: "", width: 640, height: 360, placeholder: null, color: null } : null}
                  title={stream.name}
                  detail={stream.status === "offline" ? "Offline" : "Live"}
                />
              ))}
            </div>
          )}
        </TvQueryState>
      </div>
    </TvShell>
  );
}
