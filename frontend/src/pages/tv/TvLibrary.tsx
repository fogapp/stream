import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { librariesQuery } from "@/lib/queries";
import { TvCard } from "@/components/tv/TvCard";
import { TvShell } from "@/components/tv/TvShell";
import { TvQueryState } from "@/components/tv/TvQueryState";
import { LoadMore } from "@/components/ui/LoadMore";
import type { Library, MovieCard, ShowCard } from "@/types";
import { TvChannels, TvHomeVideos, TvLiveStreams } from "@/pages/tv/TvLibraryKinds";
import { TV_PAGE } from "@/lib/tv";

/** A film or TV library on the TV (PROPOSAL §7.4): every poster, A to Z. */
export function TvLibrary() {
  const { id = "" } = useParams();
  const libraries = useQuery(librariesQuery());
  const library = libraries.data?.find((candidate) => candidate.id === id);
  if (library?.kind === "channels") return <TvChannels library={library} />;
  if (library?.kind === "home_videos") return <TvHomeVideos library={library} />;
  if (library?.kind === "live") return <TvLiveStreams library={library} />;
  return <TvTitles id={id} library={library} failed={libraries.isError} retryLibraries={() => libraries.refetch()} />;
}

/** A film or TV library. */
function TvTitles({ id, library, failed, retryLibraries }: { id: string; library: Library | undefined; failed: boolean; retryLibraries: () => unknown }) {
  const shows = library?.kind === "shows";
  const titles = useInfiniteQuery({
    queryKey: shows ? keys.shows.list({ library_id: id, sort: "title" }) : keys.movies.list({ library_id: id, sort: "title" }),
    queryFn: ({ pageParam, signal }) =>
      api.get<(MovieCard | ShowCard)[]>(`/${shows ? "shows" : "movies"}?library_id=${id}&sort=title&page=${pageParam}&per=${TV_PAGE}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.length === TV_PAGE ? pages.length + 1 : undefined),
    enabled: Boolean(library),
  });
  const all = titles.data?.pages.flat() ?? [];
  const state = {
    isPending: titles.isPending,
    isError: titles.isError || failed,
    data: titles.data,
    refetch: () => (failed ? retryLibraries() : titles.refetch()),
  };

  return (
    <TvShell ready={Boolean(titles.data) || state.isError}>
      <div className="space-y-8 px-12 pt-8">
        <h1 className="text-3xl font-bold">{library?.name ?? "Library"}</h1>
        <TvQueryState
          query={state}
          errorMessage="This library didn't load."
          empty={{ title: "Nothing here yet", description: "Once it's scanned, its titles appear here." }}
          isEmpty={() => all.length === 0}
        >
          {() => (
            <>
              <div className="flex flex-wrap gap-6">
                {all.map((title) => (
                  <TvCard
                    key={title.id}
                    to={`/tv/${title.kind}/${title.id}`}
                    image={title.images.poster}
                    title={title.title}
                    detail={title.kind === "show" && title.unwatched_count ? `${title.unwatched_count} unwatched` : title.year?.toString()}
                    progress={title.kind === "movie" ? title.progress : null}
                  />
                ))}
              </div>
              <LoadMore
                hasMore={titles.hasNextPage}
                loading={titles.isFetchingNextPage}
                failed={titles.isFetchNextPageError}
                onLoad={() => void titles.fetchNextPage()}
              />
            </>
          )}
        </TvQueryState>
      </div>
    </TvShell>
  );
}
