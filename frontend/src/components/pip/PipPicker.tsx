import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, PictureInPicture2, Play, Search, Tv } from "lucide-react";
import { BaseballIcon } from "@/components/baseball/BaseballIcon";
import { FrameActionMenu, FrameActionMenuItem, FrameActionMenuSeparator } from "@/components/player/FrameActionMenu";
import { usePlayback, usePlaybackActions } from "@/hooks/usePlayback";
import { useWatchGame } from "@/hooks/useWatchGame";
import { watchChoices } from "@/lib/baseball";
import { onAt } from "@/lib/live";
import { LIVE_STREAM_KIND_OPTIONS } from "@/lib/liveStreams";
import { nowGuideQuery, useNowGuide } from "@/lib/liveGuide";
import { sameSource, type PipSource } from "@/lib/pip";
import { baseballDayQuery, baseballQuery, homeHubsQuery, allLiveStreamsQuery } from "@/lib/queries";
import type { Airing, EpisodeCard, GuideStation, MovieCard, VideoCard } from "@/types";

/** Looks like the player's own buttons beside it. */
const TRIGGER = "h-auto w-auto rounded-[var(--radius-control)] bg-transparent p-2.5 text-muted hover:bg-surface-raised hover:text-foreground";

/** Past this many channels, they're found by typing, in a list of their own. */
const SEARCH_FROM = 6;
/** Fetched before the menu is opened, so it opens on them — once playback has started. */
const PREFETCH_AFTER_MS = 1_500;
const PICKER_STALE_MS = 60_000;
const pickerHomeQuery = () => ({ ...homeHubsQuery(), staleTime: PICKER_STALE_MS });
const pickerStreamsQuery = () => ({ ...allLiveStreamsQuery(), staleTime: PICKER_STALE_MS });

function cardSource(card: MovieCard | EpisodeCard | VideoCard): PipSource {
  const title = card.kind === "episode" ? [card.show?.title, card.code].filter(Boolean).join(" · ") || (card.title ?? "Episode") : card.title;
  return { kind: "title", playable: card.kind, id: card.id, title };
}

/**
 * The player's picture-in-picture button (PROPOSAL §7.3): something else
 * to watch in the inset over what's playing — a camera, a baseball game
 * on now, a Grid channel on now, or something from Continue watching. Anything else is a Play away
 * on its own page, as Picture in picture beside Play.
 */
export function PipPicker({ playing }: { playing: PipSource }) {
  const { openPip } = usePlaybackActions();
  // The menu's lists render only once it's open: fetch them beforehand.
  const queryClient = useQueryClient();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void queryClient.prefetchQuery(pickerStreamsQuery());
      void queryClient.prefetchQuery(nowGuideQuery());
      void queryClient.prefetchQuery(pickerHomeQuery());
      void queryClient.prefetchQuery(baseballQuery());
    }, PREFETCH_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [queryClient]);
  return (
    <FrameActionMenu label="Picture in picture" className={TRIGGER} icon={<PictureInPicture2 className="h-5 w-5" aria-hidden />}>
      {(close) => (
        <PipChoices
          playing={playing}
          onChoose={(source) => {
            openPip(source);
            close();
          }}
        />
      )}
    </FrameActionMenu>
  );
}

function PipChoices({ playing, onChoose }: { playing: PipSource; onChoose: (source: PipSource) => void }) {
  const { pip } = usePlayback();
  const streams = useQuery(pickerStreamsQuery());
  const guide = useNowGuide();
  const home = useQuery(pickerHomeQuery());
  // Baseball's games on now, once there's an MLB.tv account: a team's stream, found when it's chosen.
  const baseball = useQuery(baseballQuery());
  const day = useQuery({
    ...baseballDayQuery(null),
    enabled: baseball.data?.available === true,
  });
  const games = (day.data?.games ?? []).filter((game) => game.watchable);
  const watch = useWatchGame((answer) => onChoose({ kind: "stream", id: answer.live_stream_id, title: answer.name }));

  const now = Date.now();
  const stations = (guide.data?.stations ?? []).flatMap((station) => {
    const airing = onAt(station, now).current;
    return airing ? [{ station, airing }] : [];
  });
  const hub = home.data?.hubs.find((candidate) => candidate.kind === "continue");
  const continuing = hub?.kind === "continue" ? hub.items : [];

  const item = (source: PipSource, label: string, icon: ReactNode, key: string) => {
    const main = sameSource(source, playing);
    const inset = sameSource(source, pip);
    return (
      <FrameActionMenuItem key={key} icon={inset ? <Check className="h-4 w-4" aria-hidden /> : icon} disabled={main || inset} onSelect={() => onChoose(source)}>
        {label}
        {main ? <span className="text-muted"> · playing</span> : null}
      </FrameActionMenuItem>
    );
  };
  const status = (query: { isPending: boolean; isError: boolean }, what: string) =>
    query.isPending ? <p className="px-2.5 py-1.5 text-sm text-muted">Loading {what}…</p> : query.isError ? <p className="px-2.5 py-1.5 text-sm text-negative">Couldn't load {what}.</p> : null;

  return (
    <div className="w-72">
      {streams.isPending || streams.isError || (streams.data?.length ?? 0) > 0 ? <FrameActionMenuSeparator label="Cameras and streams" /> : null}
      {status(streams, "streams")}
      {streams.data?.map((stream) => {
        const Icon = LIVE_STREAM_KIND_OPTIONS[stream.kind].icon;
        return item({ kind: "stream", id: stream.id, title: stream.name }, stream.name, <Icon className="h-4 w-4" aria-hidden />, `stream:${stream.id}`);
      })}
      {games.length > 0 ? <FrameActionMenuSeparator label="Baseball now" /> : null}
      {games.flatMap((game) =>
        watchChoices(game).map((choice) => (
          <FrameActionMenuItem
            key={`game:${game.id}:${choice.side}`}
            icon={<BaseballIcon className="h-4 w-4" aria-hidden />}
            disabled={watch.isPending}
            onSelect={() => watch.mutate({ gameId: game.id, side: choice.side })}
          >
            {game.away.team.abbreviation} at {game.home.team.abbreviation}
            <span className="text-muted"> · {choice.team ? `${choice.team} broadcast` : (choice.channel ?? "MLB.tv")}</span>
          </FrameActionMenuItem>
        )),
      )}
      {guide.isPending || guide.isError || stations.length > 0 ? <FrameActionMenuSeparator label="On the Grid now" /> : null}
      {status(guide, "the guide")}
      {stations.length > SEARCH_FROM ? (
        <ChannelSearch stations={stations} item={item} />
      ) : (
        stations.map(({ station, airing }) => item(stationSource(station), `${station.number} ${station.name} · ${airing.title}`, <Tv className="h-4 w-4" aria-hidden />, `station:${station.id}`))
      )}
      {home.isPending || home.isError || continuing.length > 0 ? <FrameActionMenuSeparator label="Continue watching" /> : null}
      {status(home, "Continue watching")}
      {continuing.map((card) => {
        const source = cardSource(card);
        return item(source, source.title, <Play className="h-4 w-4" aria-hidden />, `${card.kind}:${card.id}`);
      })}
      {streams.isSuccess && guide.isSuccess && home.isSuccess && streams.data.length + stations.length + continuing.length + games.length === 0 ? (
        <p className="px-2.5 py-2 text-sm text-muted">Nothing to offer here. On any title's page, Picture in picture is beside Play.</p>
      ) : null}
    </div>
  );
}

type OnNow = { station: GuideStation; airing: Airing };

function stationSource(station: GuideStation): PipSource {
  return { kind: "station", stationId: station.id, number: station.number, title: station.name };
}

/**
 * The Grid's channels when there are many: a field that narrows them by
 * number, name or what's on, over a list of its own that scrolls. Typing
 * anywhere in the menu lands here; ↓ walks into the list, Enter takes the
 * first match.
 */
function ChannelSearch({ stations, item }: { stations: OnNow[]; item: (source: PipSource, label: string, icon: ReactNode, key: string) => ReactNode }) {
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = stations.filter(({ station, airing }) => {
    const text = `${station.number} ${station.name} ${airing.title} ${airing.subtitle ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  // A channel's number typed whole comes first.
  const exact = query.trim();
  const shown = exact ? [...matches.filter(({ station }) => station.number === exact), ...matches.filter(({ station }) => station.number !== exact)] : matches;
  const enabled = () => Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" || event.key === "Tab") return; // the menu's: close it
    event.stopPropagation(); // the rest are the field's own (Home, End, ←, →), not the menu's
    if (event.key === "ArrowDown") {
      event.preventDefault();
      enabled()[0]?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      enabled()[0]?.click();
    }
  };

  // A letter or digit typed on a menu item starts a search.
  useEffect(() => {
    const menu = field.current?.closest<HTMLElement>('[role="menu"]');
    if (!menu) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.target === field.current || event.key.length !== 1 || event.key === " " || event.metaKey || event.ctrlKey || event.altKey) return;
      field.current?.focus();
    };
    menu.addEventListener("keydown", onKey);
    return () => menu.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="space-y-1">
      <div className="relative px-1 pb-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={field}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onFieldKey}
          placeholder={`Find one of ${stations.length} channels`}
          aria-label="Find a channel"
          className="h-8 w-full rounded-[var(--radius-control)] border border-border bg-input pl-8 pr-2 text-sm text-foreground placeholder:text-muted"
        />
      </div>
      <div ref={list} className="max-h-56 overflow-y-auto" aria-label="Channels on now">
        {shown.length === 0 ? <p className="px-2.5 py-1.5 text-sm text-muted">No channel matches “{query.trim()}”.</p> : null}
        {shown.map(({ station, airing }) =>
          item(stationSource(station), `${station.number} ${station.name} · ${airing.title}`, <Tv className="h-4 w-4" aria-hidden />, `station:${station.id}`),
        )}
      </div>
    </div>
  );
}
