import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Check, Eye, Info, Pencil, Play, Layers } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatRuntime } from "@/lib/format";
import { arrivedEpisodes } from "@/lib/hook";
import { MEDIA_FILE_STATE_LABELS } from "@/lib/libraries";
import { keys } from "@/lib/queryKeys";
import { refreshRatedEpisode } from "@/lib/rated";
import { defaultSeason, seasonQuery, showQuery } from "@/lib/queries";
import { useSetWatched } from "@/hooks/useSetWatched";
import { ArtworkImage } from "@/components/viewing/ArtworkImage";
import { CastRow } from "@/components/viewing/CastRow";
import { Extras } from "@/components/viewing/Extras";
import { MoreLikeThis } from "@/components/viewing/MoreLikeThis";
import { ForProfiles } from "@/components/viewing/ForProfiles";
import { DownloadButton } from "@/components/viewing/DownloadButton";
import { ActionMenu, ActionMenuLink, ActionMenuSeparator } from "@/components/ui/ActionMenu";
import { ItemActions } from "@/components/viewing/ItemActions";
import { AddToPlaylist } from "@/components/viewing/AddToPlaylist";
import { StarRating } from "@/components/viewing/StarRating";
import { AddToCollection, PartOf } from "@/components/viewing/CollectionLinks";
import { Hero } from "@/components/viewing/Hero";
import { MetadataEditor } from "@/components/viewing/lazyEditors";
import { useAuth } from "@/hooks/useAuth";
import { PlayButtons } from "@/components/viewing/PlayButton";
import { ShowActions } from "@/components/viewing/ShowActions";
import { ShuffleShow } from "@/components/viewing/ShuffleShow";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState, QueryState } from "@/components/ui/PageState";
import { TabList, TabPanel, Tabs } from "@/components/ui/Tabs";
import type { SeasonEpisode, ShowDetail as Show } from "@/types";

/** An episode's menus drawn as the buttons beside them, not a round "…". */
const BOXED = "w-auto rounded-[var(--radius-control)] border border-border bg-surface-raised px-3 text-muted hover:text-foreground aria-expanded:text-foreground";

/** A show's page: Play next, seasons, episodes (PROPOSAL §7.2). */
export function ShowDetail() {
  const { id = "" } = useParams();
  const show = useQuery(showQuery(id));
  // A season named in the address (a request's toast, Recently added) is
  // asked for alongside the show rather than after it.
  const [params] = useSearchParams();
  const named = Number(params.get("season"));
  useQuery({ ...seasonQuery(id, named), enabled: Boolean(id) && Number.isInteger(named) && named > 0 });
  return (
    <QueryState query={show} errorMessage="Could not load this show.">
      {(detail) => <ShowPage show={detail} />}
    </QueryState>
  );
}

function ShowPage({ show }: { show: Show }) {
  const [params, setParams] = useSearchParams();
  // From a request's toast: the season it named, and the episodes to point
  // out there. Choosing another season is a new place, and drops them.
  const { state } = useLocation();
  const arrived = useMemo(() => arrivedEpisodes(state), [state]);
  const queryClient = useQueryClient();
  const seasons = show.seasons.filter((season) => season.available_count > 0);
  const fallback = defaultSeason(show);
  const requested = Number(params.get("season"));
  const active = seasons.some((season) => season.season_number === requested) ? requested : fallback;
  // Every episode, and with it Continue watching and Next up on Home.
  const markAll = useSetWatched();
  const facts = [show.year, show.network, show.content_rating, show.genres.slice(0, 3).join(", ")].filter(Boolean);
  const next = show.next_up;
  const [editing, setEditing] = useState(false);

  return (
    <div className="pb-10">
      <Hero images={show.images} title={show.title}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          {facts.map((fact) => (
            <span key={String(fact)}>{fact}</span>
          ))}
          {show.status ? <span>{show.status}</span> : null}
        </div>
        <StarRating kind="show" id={show.id} value={show.my_rating} onChange={() => void queryClient.invalidateQueries({ queryKey: keys.shows.detail(show.id) })} />
        {show.overview ? <p className="max-w-3xl text-sm leading-relaxed text-foreground/90 sm:text-base">{show.overview}</p> : null}
        <PartOf collections={show.collections} />
        <div className="flex flex-wrap items-center gap-2">
          {next ? (
            <PlayButtons
              kind="episode"
              id={next.episode_id}
              resumeAt={next.resume_at}
              label={next.started_show ? `Play next: ${next.code}` : `Play ${next.code}`}
            />
          ) : null}
          <ForProfiles item={{ kind: "show", id: show.id }} />
          <AddToCollection
            item={{ kind: "show", id: show.id }}
            member={show.collections}
            onChange={() => void queryClient.invalidateQueries({ queryKey: keys.shows.detail(show.id) })}
          />
          <ShowActions show={show} editing={editing} onEdit={() => setEditing((value) => !value)} />
          <ShuffleShow show={show} />
          {show.unwatched_count > 0 ? (
            <Button size="lg" variant="ghost" onClick={() => markAll.mutate({ item: show, watched: true })} disabled={markAll.isPending}>
              <Eye className="h-4 w-4" aria-hidden />
              Mark all watched
            </Button>
          ) : null}
        </div>
      </Hero>
      <div className="space-y-8">
        {editing ? (
          <div className="px-4 sm:px-6 lg:px-8">
            <MetadataEditor
              kind="show"
              id={show.id}
              values={show as unknown as Record<string, unknown>}
              locked={show.locked_fields}
              onSaved={() => {
                setEditing(false);
                void queryClient.invalidateQueries({ queryKey: keys.shows.all });
              }}
              onUnlocked={() => void queryClient.invalidateQueries({ queryKey: keys.shows.all })}
              onCancel={() => setEditing(false)}
            />
          </div>
        ) : null}
        {active === undefined ? (
          <EmptyState title="No episodes yet" description="Episodes show up here as soon as their files are read." />
        ) : (
          <Tabs active={String(active)} onChange={(key) => setParams({ season: key }, { replace: true })} className="space-y-4">
            <div className="border-b border-border px-4 sm:px-6 lg:px-8">
              <TabList tabs={seasons.map((season) => ({ key: String(season.season_number), label: season.title }))} active={String(active)} label="Seasons" />
            </div>
            <TabPanel value={String(active)}>
              <Season showId={show.id} number={active} arrived={active === requested ? arrived : NONE} />
            </TabPanel>
          </Tabs>
        )}
        <Extras extras={show.extras} />
        <CastRow cast={show.cast} />
        <MoreLikeThis kind="show" id={show.id} />
      </div>
    </div>
  );
}

const NONE: number[] = [];


function Season({ showId, number, arrived }: { showId: string; number: number; arrived: number[] }) {
  const season = useQuery(seasonQuery(showId, number));
  return (
    <QueryState query={season} errorMessage="Could not load this season.">
      {(detail) => {
        const isNew = (episode: SeasonEpisode) => episode.episode_number !== null && arrived.includes(episode.episode_number);
        const first = detail.episodes.find(isNew);
        return (
          <ol className="space-y-2 px-4 sm:px-6 lg:px-8">
            {detail.episodes.map((episode) => (
              <EpisodeRow key={episode.id} episode={episode} showId={showId} seasonNumber={number} arrived={isNew(episode)} reveal={episode === first} />
            ))}
          </ol>
        );
      }}
    </QueryState>
  );
}

function EpisodeRow({
  episode,
  showId,
  seasonNumber,
  arrived = false,
  reveal = false,
}: {
  episode: SeasonEpisode;
  showId: string;
  seasonNumber: number;
  /** It just arrived and the page was opened to show it: it glows for a moment. */
  arrived?: boolean;
  /** The first of those: the page scrolls to it. */
  reveal?: boolean;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!reveal) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollIntoView?.({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [reveal]);
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const toggle = useSetWatched();
  const image = episode.images.still ?? episode.images.thumb;
  const meta = [episode.air_date ? new Date(episode.air_date).toLocaleDateString() : null, formatRuntime(episode.runtime_minutes)]
    .filter(Boolean)
    .join(" · ");

  const artwork = (
    <div className="relative w-36 shrink-0 sm:w-52">
      <ArtworkImage
        image={image}
        sizes="(min-width: 640px) 13rem, 9rem"
        className="aspect-video rounded-[var(--radius-control)] ring-1 ring-border"
        fallback={<span className="text-xs text-muted">{episode.code}</span>}
      />
      {episode.available ? (
        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
          <span className="rounded-full bg-background/80 p-2 text-foreground">
            <Play className="h-4 w-4 fill-current" aria-hidden />
          </span>
        </span>
      ) : null}
      {episode.progress ? (
        <ProgressBar variant="overlay" value={episode.progress} className="absolute inset-x-0 bottom-0 overflow-hidden rounded-b-[var(--radius-control)]" />
      ) : null}
    </div>
  );

  return (
    <li ref={row} className={episode.available ? "group" : "opacity-60"}>
      <div className={cn("flex gap-3 rounded-[var(--radius-card)] p-2 hover:bg-surface sm:gap-4", arrived && "animate-arrived")}>
        {episode.available ? (
          <div className="relative shrink-0">
            <Link to={`/watch/episode/${episode.id}`} aria-label={`Play ${episode.code}`}>
              {artwork}
            </Link>
            <ItemActions item={{ ...episode, show: null }} className="absolute bottom-1.5 right-1.5" />
          </div>
        ) : (
          artwork
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium text-foreground">
              <span className="text-muted">{episode.episode_number ?? episode.code}.</span>{" "}
              {episode.title ?? (episode.episode_number ? `Episode ${episode.episode_number}` : episode.code)}
            </p>
            <div className="flex shrink-0 gap-1">
              {episode.versions.length > 1 ? (
                <ActionMenu label={`Versions of ${episode.code}`} icon={<Layers className="h-4 w-4" aria-hidden />} className={BOXED}>
                  {() => (
                    <>
                      <ActionMenuSeparator label="Versions" />
                      {episode.versions.map((version) => (
                        <ActionMenuLink key={version.media_file_id} to={`/watch/episode/${episode.id}?version=${version.media_file_id}`}>
                          {version.edition ?? version.video ?? version.filename}
                          <span className="block truncate text-xs text-muted">{[version.video, version.audio].filter(Boolean).join(" · ")}</span>
                        </ActionMenuLink>
                      ))}
                    </>
                  )}
                </ActionMenu>
              ) : null}
              {episode.available ? <AddToPlaylist item={{ kind: "episode", id: episode.id }} align="right" /> : null}
              {episode.available ? <DownloadButton item={{ type: "episode", id: episode.id }} compact /> : null}
              {episode.files?.length ? (
                <ActionMenu label={`Files of ${episode.code}`} icon={<Info className="h-4 w-4" aria-hidden />} className={BOXED}>
                  {() => (
                    <div className="w-72">
                      <ActionMenuSeparator label="Files" />
                      {(episode.files ?? []).map((file) => (
                        <ActionMenuLink key={file.id} to={`/files/${file.id}`}>
                          <span className="block whitespace-normal break-all font-mono text-xs text-foreground">{file.path}</span>
                          <span className="block text-xs text-muted">{[file.edition, MEDIA_FILE_STATE_LABELS[file.state]].filter(Boolean).join(" · ")}</span>
                        </ActionMenuLink>
                      ))}
                    </div>
                  )}
                </ActionMenu>
              ) : null}
              {user?.role === "admin" ? (
                <IconButton label={`Edit ${episode.code}`} tooltip="Edit this episode" onClick={() => setEditing((value) => !value)} aria-expanded={editing}>
                  <Pencil className="h-4 w-4 text-muted" aria-hidden />
                </IconButton>
              ) : null}
              {episode.available ? (
                <IconButton label={episode.watched ? "Mark unwatched" : "Mark watched"} onClick={() => toggle.mutate({ item: episode, watched: !episode.watched })} disabled={toggle.isPending}>
                  <Check className={episode.watched ? "h-4 w-4 text-primary" : "h-4 w-4 text-muted"} aria-hidden />
                </IconButton>
              ) : null}
            </div>
          </div>
          {meta ? <p className="text-xs text-muted">{meta}</p> : null}
          {episode.available ? (
            <StarRating kind="episode" id={episode.id} value={episode.my_rating} small onChange={() => refreshRatedEpisode(queryClient, showId, seasonNumber)} />
          ) : null}
          {!episode.available ? <p className="text-xs text-muted">Not in your library</p> : null}
          {episode.overview ? <p className="line-clamp-2 text-sm text-muted">{episode.overview}</p> : null}
        </div>
      </div>
      {editing ? (
        <div className="p-2">
          <MetadataEditor
            kind="episode"
            id={episode.id}
            values={episode as unknown as Record<string, unknown>}
            locked={episode.locked_fields}
            onSaved={() => {
              setEditing(false);
              void queryClient.invalidateQueries({ queryKey: keys.shows.all });
            }}
            onUnlocked={() => void queryClient.invalidateQueries({ queryKey: keys.shows.all })}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : null}
    </li>
  );
}
