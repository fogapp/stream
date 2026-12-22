import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Quote, CornerDownLeft, Film, Telescope, UserRound } from "lucide-react";
import { api, apiErrorMessage } from "@/api/client";
import { LIBRARY_KIND_ICONS } from "@/lib/libraries";
import { keys } from "@/lib/queryKeys";
import { HOME_NAV, type NavEntry } from "@/lib/nav";
import { hookQuery, librariesQuery, searchQuery } from "@/lib/queries";
import { cn } from "@/lib/cn";
import { formatCaptured, formatClock } from "@/lib/format";
import { posterAt, wantLabel } from "@/lib/hook";
import { useProfile } from "@/hooks/useProfile";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useFormMutation } from "@/hooks/useFormMutation";
import { useTrackRequest } from "@/hooks/useHookRequests";
import { useVisibleNav } from "@/hooks/useVisibleNav";
import { ArtworkImage } from "@/components/viewing/ArtworkImage";
import { HookShowForm } from "@/components/hook/HookShowForm";
import { Badge } from "@/components/ui/Badge";
import { FormError } from "@/components/ui/Form";
import { IconButton } from "@/components/ui/IconButton";
import { Palette, PaletteGroup, PaletteItem } from "@/fog-ui/fog/palette";
import { Button } from "@/components/ui/Button";
import type { HookHit, HookRequestKind, HookWant, ImageInfo, LibraryKind, SearchResults } from "@/types";

interface Item {
  id: string;
  group: string;
  label: string;
  detail?: string | null;
  /** Where choosing it goes; or `run`, what choosing it does. */
  to?: string;
  run?: () => void;
  icon?: ReactNode;
  image?: ImageInfo | null;
  round?: boolean;
  /** Found through Hook: drawn as a poster with its overview beneath. */
  hit?: HookHit;
  /** Beside the row, always (a badge, a key). */
  trailing?: ReactNode;
  /** Beside the active row, what Enter does. */
  hint?: string;
}

/** Stream's own library, or Hook — what the household doesn't have yet (PROPOSAL §7.9). */
type Mode = "stream" | "hook";

const ICON = "h-4 w-4 text-muted";

const hitKey = (hit: HookHit) => `${hit.kind}-${hit.provider}-${hit.external_id}`;

/** A poster Hook found on TMDB, which Stream hasn't cached: no placeholder to paint first. */
function posterImage(url: string | null): ImageInfo | null {
  return url ? { src: url, srcset: "", width: null, height: null, placeholder: null, color: null } : null;
}

/** "Heat" matches "he", "at" and "heat"; commands are few enough to filter here. */
function LibraryIcon({ kind }: { kind: LibraryKind }) {
  const Icon = LIBRARY_KIND_ICONS[kind];
  return <Icon className={ICON} aria-hidden />;
}

/** A destination from lib/nav, as a "Go to" row. */
function goTo(entry: NavEntry): Item {
  const Icon = entry.icon;
  return { id: `go-${entry.key}`, group: "Go to", label: entry.paletteLabel ?? entry.label, to: entry.to, icon: <Icon className={ICON} aria-hidden /> };
}

/** What a search found, as rows, in the order they're listed. */
function searchItems(found: SearchResults): Item[] {
  return [
    ...found.movies.map((movie) => ({
      id: `movie-${movie.id}`, group: "Movies", label: movie.title, detail: movie.year?.toString(), to: `/movie/${movie.id}`,
      image: movie.images.poster ?? null,
    })),
    ...found.shows.map((show) => ({
      id: `show-${show.id}`, group: "Shows", label: show.title, detail: show.year?.toString(), to: `/show/${show.id}`,
      image: show.images.poster ?? null,
    })),
    ...found.episodes.map((episode) => ({
      id: `episode-${episode.id}`, group: "Episodes", label: episode.title ?? episode.code,
      detail: [episode.show?.title, episode.code].filter(Boolean).join(" · "), to: `/watch/episode/${episode.id}`,
      image: episode.images.still ?? episode.images.thumb ?? null,
    })),
    ...found.channels.map((channel) => ({
      id: `channel-${channel.id}`, group: "Channels", label: channel.title, to: `/channel/${channel.id}`, image: channel.image, round: true,
    })),
    ...found.creators.map((creator) => ({
      id: `creator-${creator.id}`, group: "Creators", label: creator.title, to: `/creator/${creator.id}`, image: creator.image, round: true,
    })),
    ...found.videos.map((video) => ({
      id: `video-${video.id}`, group: "Videos", label: video.title, detail: video.channel?.title, to: `/video/${video.id}`,
      image: video.images.thumb ?? null,
    })),
    ...found.clips.map((clip) => ({
      id: `clip-${clip.id}`, group: "Home videos", label: [clip.city, formatCaptured(clip, { dateStyle: "medium" })].filter(Boolean).join(" · "),
      detail: clip.title, to: `/clip/${clip.id}`, image: clip.images.thumb ?? null,
    })),
    ...found.said.map((hit) => ({
      id: `said-${hit.kind}-${hit.id}`, group: "Said in", label: hit.snippet.replace(/<<|>>/g, ""), detail: `${hit.title} · ${formatClock(hit.start)}`,
      to: hit.kind === "video" ? `/video/${hit.id}?t=${hit.start}` : `/watch/${hit.kind}/${hit.id}?t=${hit.start}`, icon: <Quote className={ICON} aria-hidden />,
    })),
    ...found.collections.map((collection) => ({
      id: `collection-${collection.id}`, group: "Collections", label: collection.title, to: `/collection/${collection.id}`,
      image: collection.image,
    })),
    ...found.people.map((person) => ({
      id: `person-${person.id}`, group: "People", label: person.name, to: `/person/${person.id}`, image: person.image, round: true,
    })),
  ];
}

function matches(label: string, query: string): boolean {
  const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return fold(label).includes(fold(query));
}

/**
 * ⌘K (PROPOSAL §7.2): jump anywhere, and search titles, episodes and
 * people across every library. Also opens on "/" when not typing.
 *
 * With Hook connected (PROPOSAL §7.9), the telescope — or ⇧↵ — looks
 * further: the same words searched as films and shows Hook can get. What
 * Stream already has says so and opens here; a film is requested with
 * Enter; a show opens in place to choose its seasons and follow it. Esc
 * comes back to Stream's own results.
 *
 * The shell is fog-ui's palette. Stream orders the rows itself (its pages,
 * then the server's search, then Hook), so they show as given.
 */
export function CommandPaletteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const kid = useProfile().profile?.kind === "kid";
  const { entries: destinations } = useVisibleNav();
  const [query, setQuery] = useState("");
  const [pendingEnter, setPendingEnter] = useState(false);
  const [mode, setMode] = useState<Mode>("stream");
  const [expanded, setExpanded] = useState<string | null>(null);
  // Changing where it looks closes whatever show was open to choose seasons.
  const switchMode = useCallback((next: Mode) => {
    setMode(next);
    setExpanded(null);
  }, []);
  const [asked, setAsked] = useState<Record<string, string>>({});
  const q = useDebouncedValue(query.trim(), 150);
  // TMDB through Hook is a slower question than Stream's own index.
  const hq = useDebouncedValue(query.trim(), 300);

  const { data: libraries } = useQuery(librariesQuery());
  const search = useQuery({
    ...searchQuery(q),
    enabled: mode === "stream" && q.length >= 2,
    placeholderData: (previous) => previous,
  });
  const hook = useQuery(hookQuery());
  const canAskHook = hook.data?.available === true && !kid;
  const hookSearch = (kind: HookRequestKind) => ({
    queryKey: keys.hook.search(kind, hq),
    queryFn: ({ signal }: { signal: AbortSignal }) => api.get<HookHit[]>(`/hook/search?kind=${kind}&q=${encodeURIComponent(hq)}`, { signal }),
    enabled: mode === "hook" && hq.length >= 2,
    placeholderData: (previous: HookHit[] | undefined) => previous,
    retry: false,
  });
  const hookMovies = useQuery(hookSearch("movie"));
  const hookShows = useQuery(hookSearch("show"));
  const track = useTrackRequest();
  const requestMovie = useFormMutation({
    mutationFn: (hit: HookHit) => api.post<HookWant>("/hook/movies", { provider: hit.provider, external_id: hit.external_id }),
    onSuccess: (want, hit) => {
      setAsked((all) => ({ ...all, [hitKey(hit)]: want.status }));
      // Its toast follows it from here: found, downloading, in Stream.
      track({ kind: "movie", id: want.id, title: want.title || hit.title, seasons: [] });
    },
    fallback: "Hook couldn't take the request",
  });
  const { mutate: request, isPending: requesting } = requestMovie;

  const items = useMemo<Item[]>(() => {
    const text = query.trim();
    if (mode === "hook") {
      if (text.length < 2) return [];
      const row = (hit: HookHit, group: string): Item => {
        const key = hitKey(hit);
        const base = { id: `hook-${key}`, group, label: hit.title, hit, detail: [hit.year, hit.network].filter(Boolean).join(" · ") || null };
        const inStream = <Badge tone="success">In Stream</Badge>;
        if (hit.kind === "show") {
          return {
            ...base,
            run: () => setExpanded((current) => (current === key ? null : key)),
            trailing: hit.in_stream_id ? inStream : null,
            hint: "Choose seasons",
          };
        }
        if (hit.in_stream_id) return { ...base, to: `/movie/${hit.in_stream_id}`, trailing: inStream, hint: "Open" };
        const status = asked[key] ?? (hit.requested ? "wanted" : null);
        if (status) return { ...base, trailing: <Badge>{wantLabel(status)}</Badge> };
        return { ...base, run: () => request(hit), hint: requesting ? "Asking Hook…" : "Request" };
      };
      return [...(hookMovies.data ?? []).map((hit) => row(hit, "Movies")), ...(hookShows.data ?? []).map((hit) => row(hit, "Shows"))];
    }

    // Home, each library, then the sidebar's destinations (lib/nav).
    const commands: Item[] = [
      goTo(HOME_NAV),
      ...(libraries ?? []).map((library) => ({
        id: `go-library-${library.id}`,
        group: "Go to",
        label: library.name,
        to: `/library/${library.id}`,
        icon: <LibraryIcon kind={library.kind} />,
      })),
      ...destinations.map(goTo),
    ];
    const shown = text ? commands.filter((command) => matches(command.label, text)) : commands;
    // Last, whatever Stream finds: the same words, asked of Hook.
    const further: Item[] =
      canAskHook && text.length >= 2
        ? [
            {
              id: "ask-hook",
              group: "Not in Stream?",
              label: `Look for “${text}” in Hook`,
              run: () => switchMode("hook"),
              icon: <Telescope className={ICON} aria-hidden />,
              trailing: <kbd className="hidden rounded border border-border px-1.5 text-xs text-muted sm:inline">⇧↵</kbd>,
            },
          ]
        : [];
    const found = text.length >= 2 ? search.data : undefined;
    if (!found) return [...shown, ...further];
    // A page whose name you typed beats a title that merely resembles it.
    return [
      ...shown,
      ...searchItems(found),
      ...further,
    ];
  }, [libraries, destinations, switchMode, query, search.data, mode, hookMovies.data, hookShows.data, asked, canAskHook, request, requesting]);

  // Enter pressed before the results for what's typed arrived: the last
  // query's results are still on screen, so wait for these.
  const typed = query.trim();
  const settled =
    typed.length < 2 ||
    (mode === "hook" ? hq === typed && !hookMovies.isFetching && !hookShows.isFetching : q === typed && !search.isFetching);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    if (item.to) {
      onOpenChange(false);
      navigate(item.to);
    } else {
      item.run?.();
    }
  };

  // Enter, once what it was pressed for has come: the first row, as then.
  const chooseFirst = useEffectEvent(() => choose(items[0]));
  useEffect(() => {
    if (!pendingEnter || !settled) return;
    setPendingEnter(false);
    chooseFirst();
  }, [pendingEnter, settled]);

  const focusField = () => document.querySelector<HTMLInputElement>('[data-slot="palette"] [cmdk-input]')?.focus();
  const lookFurther = () => {
    switchMode("hook");
    focusField();
  };

  // ⇧↵ looks further; Enter before the results for what's typed have come
  // waits for them. The rest (arrows, Enter on the highlighted row) is cmdk's.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter") return;
    if (event.shiftKey) {
      if (mode === "stream" && canAskHook) lookFurther();
      event.preventDefault();
    } else if (!settled) {
      event.preventDefault();
      setPendingEnter(true);
    }
  };

  // Escape steps back before it closes: a show open to choose seasons, then
  // Hook's results back to Stream's.
  const stepBack = (event: KeyboardEvent) => {
    if (expanded) {
      setExpanded(null);
      focusField();
    } else if (mode === "hook") switchMode("stream");
    else return;
    event.preventDefault();
  };

  // A heading over each run of one group, in the order the rows come.
  const groups = items.reduce<{ name: string; items: Item[] }[]>((all, item) => {
    const last = all[all.length - 1];
    if (last && last.name === item.group) last.items.push(item);
    else all.push({ name: item.group, items: [item] });
    return all;
  }, []);
  const searching = typed.length >= 2 && (mode === "hook" ? !settled : search.isFetching || q !== typed);
  const hookFailures =
    mode === "hook"
      ? (
          [
            ["films", hookMovies.error],
            ["shows", hookShows.error],
          ] as const
        )
          .filter(([, error]) => error)
          .map(([what, error]) => apiErrorMessage(error, `Hook couldn't search ${what}.`))
      : [];
  // A failed search is said as one, never as "nothing matches".
  const searchFailure =
    mode === "stream" && typed.length >= 2 && search.isError && !search.isFetching
      ? apiErrorMessage(search.error, "Search isn't answering right now.")
      : null;
  const empty =
    mode === "stream"
      ? searching
        ? "Searching…"
        : searchFailure
          ? null
          : `Nothing matches “${typed}”.`
      : typed.length < 2
        ? "Type the name of a film or a show, and Hook looks for it."
        : searching
          ? "Asking Hook…"
          : hookFailures.length > 0
            ? null
            : `Hook found nothing called “${typed}”.`;
  const failures = (
    <>
      {mode === "hook" ? <FormError message={requestMovie.errorMessage} className="px-2 py-1" /> : null}
      {hookFailures.map((failure) => (
        <p key={failure} role="alert" className="px-3 py-1 text-sm text-negative">
          {failure}
        </p>
      ))}
      {searchFailure ? (
        <div role="alert" className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-negative">
          <span>{searchFailure}</span>
          <Button variant="secondary" size="sm" onClick={() => void search.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
    </>
  );

  return (
    <Palette
      open={open}
      onOpenChange={onOpenChange}
      title={mode === "hook" ? "Find a film or show for Hook to get" : "Search titles, people, or go to a page"}
      placeholder={mode === "hook" ? "Find a film or show to request…" : "Search titles, people, or go to…"}
      search={query}
      onSearchChange={(next) => {
        setQuery(next);
        setExpanded(null);
      }}
      filter={false}
      // Said only with no rows; a failure is said in its place.
      empty={empty ?? failures}
      onKeyDown={onKeyDown}
      onEscapeKeyDown={stepBack}
      icon={mode === "hook" ? <Telescope className="h-4 w-4 shrink-0 text-primary" aria-hidden /> : undefined}
      // Where it's looking, and the telescope that changes it.
      toolbar={
        canAskHook || mode === "hook" ? (
          <>
            <span className={cn("min-w-0 flex-1 text-xs", mode === "hook" ? "text-foreground" : "text-muted")}>
              {mode === "hook"
                ? "Looking in Hook for what Stream doesn't have yet. Enter requests a film; a show opens to choose its seasons."
                : "Searching Stream. Not here? ⇧↵ looks in Hook."}
            </span>
            {canAskHook ? (
              <IconButton
                label={mode === "hook" ? "Back to Stream's results" : "Look for it in Hook"}
                tooltip={mode === "hook" ? "Back to Stream (esc)" : "Look for it in Hook (⇧↵)"}
                aria-pressed={mode === "hook"}
                onClick={() => (mode === "hook" ? switchMode("stream") : lookFurther())}
                className={cn("-my-1 shrink-0 p-1", mode === "hook" && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}
              >
                <Telescope className="h-4 w-4" aria-hidden />
              </IconButton>
            ) : null}
          </>
        ) : null
      }
      footer={<span>{mode === "hook" ? "↑↓ to move · ↵ to choose · esc back to Stream" : "↑↓ to move · ↵ to go · esc to close"}</span>}
    >
      {groups.map((group, n) => (
        <PaletteGroup key={`${group.name}-${n}`} heading={group.name}>
          {group.items.map((item) => (
            <Row
              key={item.id}
              item={item}
              onChoose={() => choose(item)}
              // A show's row opens its seasons beneath it.
              expanded={item.hit?.kind === "show" ? expanded === hitKey(item.hit) : undefined}
            >
              {item.hit && expanded === hitKey(item.hit) ? (
                // The form's own keys (Enter on a season, arrows) are its, not the list's.
                <div onKeyDown={(event) => event.stopPropagation()}>
                  <HookShowForm
                    hit={item.hit}
                    onClose={() => {
                      setExpanded(null);
                      focusField();
                    }}
                    onOpen={() => onOpenChange(false)}
                  />
                </div>
              ) : null}
            </Row>
          ))}
        </PaletteGroup>
      ))}
      {items.length > 0 ? failures : null}
    </Palette>
  );
}

/**
 * One row: a poster, a picture or an icon; the label (a Hook find's year,
 * network and overview under it); what it already is (a badge, a key); and,
 * on the highlighted row, what Enter does.
 */
function Row({ item, onChoose, expanded, children }: { item: Item; onChoose: () => void; expanded?: boolean; children: ReactNode }) {
  const lead = item.hit ? (
    <ArtworkImage
      image={posterImage(posterAt(item.hit.poster_url))}
      sizes="2rem"
      className="h-12 w-8 shrink-0 rounded ring-1 ring-border"
      fallback={<Film className="h-4 w-4 text-muted" aria-hidden />}
    />
  ) : item.icon ? (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center">{item.icon}</span>
  ) : (
    <ArtworkImage
      image={item.image ?? null}
      sizes="2rem"
      className={cn("h-8 w-8 shrink-0 ring-1 ring-border", item.round ? "rounded-full" : "rounded")}
      fallback={item.round ? <UserRound className="h-4 w-4 text-muted" aria-hidden /> : <Film className="h-4 w-4 text-muted" aria-hidden />}
    />
  );
  const enter = item.hint || item.to || item.run ? (
    <span className="hidden items-center gap-1.5 tracking-normal group-data-[selected=true]/row:flex">
      {item.hint ? <span className="hidden sm:inline">{item.hint}</span> : null}
      {item.to || item.run ? <CornerDownLeft className="h-3.5 w-3.5 text-muted" aria-hidden /> : null}
    </span>
  ) : undefined;
  return (
    <>
      <PaletteItem
        value={item.id}
        icon={lead}
        hint={item.hit ? item.trailing : (item.detail ?? item.trailing)}
        shortcut={enter}
        onSelect={onChoose}
        aria-expanded={expanded}
        className="group/row gap-3"
      >
        {item.hit ? (
          <span className="block min-w-0">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="max-w-full shrink-0 truncate">{item.label}</span>
              {/* On a phone the year and network give way before the title does. */}
              {item.detail ? <span className="min-w-0 shrink-[4] truncate text-xs text-muted">{item.detail}</span> : null}
            </span>
            {item.hit.overview ? <span className="block truncate text-xs text-muted">{item.hit.overview}</span> : null}
          </span>
        ) : (
          item.label
        )}
      </PaletteItem>
      {children}
    </>
  );
}
