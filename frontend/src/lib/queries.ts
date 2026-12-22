import { infiniteQueryOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { refreshEvery as baseballRefreshEvery } from "@/lib/baseball";
import { keys } from "@/lib/queryKeys";
import type {
  About,
  AppConnection,
  BaseballAvailability,
  BaseballDay,
  BasketballAvailability,
  CreatorFeed,
  CreatorFeedCard,
  CreatorFeedVideo,
  HomeHubs,
  HookAvailability,
  Library,
  LiveStream,
  MovieDetail,
  PlaylistCard,
  ProfileInfo,
  SearchResults,
  SeasonDetail,
  ShowDetail,
  Station,
  VideoDetail,
} from "@/types";

/**
 * Queries several screens share, defined once so every screen asks the same
 * way and caches the same way. This is reference data: it changes when
 * someone edits it in Settings, and those edits invalidate these keys, so a
 * minute's staleness only spares refetches — it never shows an edit late.
 */
const REFERENCE_STALE_MS = 60_000;

export const aboutQuery = () =>
  queryOptions({ queryKey: keys.about.detail(), queryFn: ({ signal }) => api.get<About>("/about", { signal }), staleTime: REFERENCE_STALE_MS });

/** The household's libraries: the sidebar's, the pickers' and Settings'. */
export const librariesQuery = () =>
  queryOptions({ queryKey: keys.libraries.list(), queryFn: ({ signal }) => api.get<Library[]>("/libraries", { signal }), staleTime: REFERENCE_STALE_MS });

export const profilesQuery = () =>
  queryOptions({ queryKey: keys.profiles.list(), queryFn: ({ signal }) => api.get<ProfileInfo[]>("/profiles", { signal }), staleTime: REFERENCE_STALE_MS });

/** The watching profile's playlists. Adding to one invalidates this key. */
export const playlistsQuery = () =>
  queryOptions({ queryKey: keys.playlists.list(), queryFn: ({ signal }) => api.get<PlaylistCard[]>("/playlists", { signal }), staleTime: REFERENCE_STALE_MS });

/** Whether the household has an MLB.tv account: Baseball in the sidebar, and its games in Picture in picture. Saving or forgetting the account invalidates it. */
export const baseballQuery = () =>
  queryOptions({
    queryKey: keys.baseball.availability(),
    queryFn: ({ signal }) => api.get<BaseballAvailability>("/baseball", { signal }),
    staleTime: REFERENCE_STALE_MS,
  });

/** Whether the household turned on NBA League Pass: Basketball in the sidebar. Turning it on or off invalidates it. */
export const basketballQuery = () =>
  queryOptions({
    queryKey: keys.basketball.availability(),
    queryFn: ({ signal }) => api.get<BasketballAvailability>("/basketball", { signal }),
    staleTime: REFERENCE_STALE_MS,
  });

/** The other fog apps Stream can be connected to; empty outside fog. An admin's. */
export const appConnectionsQuery = () =>
  queryOptions({
    queryKey: keys.appConnections.all,
    queryFn: ({ signal }) => api.get<AppConnection[]>("/app_connections", { signal }),
    staleTime: 60_000,
  });

/** Whether Hook is connected: fog sets that, and redeploys. */
export const hookQuery = () =>
  queryOptions({ queryKey: keys.hook.availability(), queryFn: ({ signal }) => api.get<HookAvailability>("/hook", { signal }), staleTime: 5 * 60_000 });

/** A live library's cameras and web streams. */
export const liveStreamsQuery = (libraryId: string) =>
  queryOptions({
    queryKey: keys.liveStreams.list(libraryId),
    queryFn: ({ signal }) => api.get<LiveStream[]>(`/live_streams?library_id=${libraryId}`, { signal }),
    // The pictures are retaken every few minutes, and whether each answers;
    // a new stream's first picture is a few seconds away.
    refetchInterval: (query) => (query.state.data?.some((stream) => !stream.still_url) ? 5_000 : 60_000),
  });

/*
 * Queries more than one screen reads, so they share a cache entry: each
 * site spreads the factory and adds its own `enabled` or `placeholderData`.
 * Not reference data, so no staleTime beyond the client's default.
 */

/** Every camera and web stream this profile may watch (PROPOSAL §7.8): Picture in picture's picker. */
export const allLiveStreamsQuery = () =>
  queryOptions({ queryKey: keys.liveStreams.list(), queryFn: ({ signal }) => api.get<LiveStream[]>("/live_streams", { signal }) });

/** The home screen's rows: Home, the TV's home, and Picture in picture's picker. */
export const homeHubsQuery = () => queryOptions({ queryKey: keys.home.hubs(), queryFn: ({ signal }) => api.get<HomeHubs>("/home", { signal }) });

/** A film's page: its detail page and the TV's title page. */
export const movieQuery = (id: string) =>
  queryOptions({ queryKey: keys.movies.detail(id), queryFn: ({ signal }) => api.get<MovieDetail>(`/movies/${id}`, { signal }) });

/** A show's page: its detail page and the TV's title page. */
export const showQuery = (id: string) =>
  queryOptions({ queryKey: keys.shows.detail(id), queryFn: ({ signal }) => api.get<ShowDetail>(`/shows/${id}`, { signal }) });

/**
 * The season a show's page opens on when none is asked for: its first
 * regular season with something in it, else the specials.
 */
export function defaultSeason(show: Pick<ShowDetail, "seasons">): number | undefined {
  const seasons = show.seasons.filter((season) => season.available_count > 0);
  return (seasons.find((season) => season.season_number > 0) ?? seasons[0])?.season_number;
}

/**
 * Asks ahead for what a title's page will show, so opening it is a cache
 * hit: a film's detail; a show's detail and then the season it opens on
 * (the one named, else its default) — the show page's two requests made
 * before it's opened rather than one after the other once it is. Anything
 * fetched within the client's staleTime isn't asked for again.
 */
export async function prefetchTitle(queryClient: QueryClient, kind: "movie" | "show", id: string, season?: number | null) {
  if (kind === "movie") return queryClient.prefetchQuery(movieQuery(id));
  if (season != null) void queryClient.prefetchQuery(seasonQuery(id, season));
  const show = await queryClient.fetchQuery(showQuery(id)).catch(() => null);
  const opens = season ?? (show && defaultSeason(show));
  if (opens != null && opens !== season) await queryClient.prefetchQuery(seasonQuery(id, opens));
}

/** One season's episodes: the show page, the TV's title page, Shuffle, the player's panel. */
export const seasonQuery = (showId: string, number: number) =>
  queryOptions({
    queryKey: keys.shows.season(showId, number),
    queryFn: ({ signal }) => api.get<SeasonDetail>(`/shows/${showId}/seasons/${number}`, { signal }),
  });

/** A YouTube video's page: its detail, the player's end screen and panel. */
export const videoQuery = (id: string) =>
  queryOptions({ queryKey: keys.videos.detail(id), queryFn: ({ signal }) => api.get<VideoDetail>(`/videos/${id}`, { signal }) });

/** The catalog's search. Sites gate it on a minimum length with `enabled`. */
export const searchQuery = (q: string) =>
  queryOptions({ queryKey: keys.search.results(q), queryFn: ({ signal }) => api.get<SearchResults>(`/search?q=${encodeURIComponent(q)}`, { signal }) });

/** Grid's channels; `hidden` includes the ones this profile hid. */
export const stationsQuery = (hidden: boolean) =>
  queryOptions({
    queryKey: keys.live.stations(hidden),
    queryFn: ({ signal }) => api.get<Station[]>(hidden ? "/stations?hidden=1" : "/stations", { signal }),
  });

/** A day of baseball (today when null), refreshed while games are on. */
export const baseballDayQuery = (date: string | null) =>
  queryOptions({
    queryKey: keys.baseball.day(date),
    queryFn: ({ signal }) => api.get<BaseballDay>(`/baseball/games${date ? `?date=${encodeURIComponent(date)}` : ""}`, { signal }),
    refetchInterval: (query) => baseballRefreshEvery(query.state.data),
  });

/** Creators there's something to watch of: the TV's row, a member's Creators page. */
export const creatorFeedsQuery = () =>
  queryOptions({ queryKey: keys.creators.feeds(), queryFn: ({ signal }) => api.get<CreatorFeedCard[]>("/creator_feeds", { signal }) });

/** Who a creator is and what there is of them, for this profile. */
export const creatorFeedQuery = (id: string) =>
  queryOptions({ queryKey: keys.creators.feed(id), queryFn: ({ signal }) => api.get<CreatorFeed>(`/creator_feeds/${id}`, { signal }) });

const CREATOR_PAGE = 60;

/** A creator's videos in the library, newest first, a page at a time. */
export const creatorFeedVideosQuery = (id: string, filters: { role: string; unwatched: boolean }) =>
  infiniteQueryOptions({
    queryKey: keys.creators.feedVideos(id, filters),
    queryFn: ({ pageParam, signal }) =>
      api.get<CreatorFeedVideo[]>(
        `/creator_feeds/${id}/videos?${new URLSearchParams({ role: filters.role, unwatched: String(filters.unwatched), page: String(pageParam), per: String(CREATOR_PAGE) }).toString()}`,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.length === CREATOR_PAGE ? pages.length + 1 : undefined),
  });
