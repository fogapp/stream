import { formatDay } from "@/lib/format";
import type { HookFollow, HookProgress, HookRequestKind, HookSeason, HookShowAsked } from "@/types";

/**
 * Asking Hook from the palette (PROPOSAL §7.9): how a show's season reads
 * against what Stream already plays, and what the ask button says.
 */

/** Where a season stands: nothing left to ask for, or what asking would add. */
export interface SeasonStanding {
  label: string;
  hint: string;
  /** Everything is in Stream or already asked for. */
  settled: boolean;
}

function seasonLabel(number: number): string {
  return number === 0 ? "Specials" : `Season ${number}`;
}

function episodes(count: number): string {
  return count === 1 ? "1 episode" : `${count} episodes`;
}

export function seasonStanding(season: HookSeason): SeasonStanding {
  const label = seasonLabel(season.number);
  const { episodes: total, aired, in_stream: held, requested } = season;
  if (total > 0 && held >= total) return { label, hint: "In Stream", settled: true };
  if (total > 0 && requested >= total) return { label, hint: "Requested", settled: true };
  if (aired === 0) {
    return { label, hint: season.next_air_date ? `Airs ${formatDay(season.next_air_date)}` : "Not aired yet", settled: false };
  }
  if (held > 0) return { label, hint: `${held} of ${total} in Stream`, settled: false };
  if (requested > 0) return { label, hint: `${requested} of ${total} requested`, settled: false };
  return { label, hint: episodes(total), settled: false };
}

export function hookFollow(follow: boolean, futureOnly: boolean): HookFollow | undefined {
  if (!follow) return undefined;
  return futureOnly ? "future" : "everything";
}

/** "Request 2 seasons and follow", "Request Specials", "Follow". */
export function askLabel(seasons: readonly number[], follow: boolean): string {
  if (seasons.length === 0) return follow ? "Follow" : "Request";
  const what = seasons.length === 1 ? seasonLabel(seasons[0]!) : `${seasons.length} seasons`;
  return `Request ${what}${follow ? " and follow" : ""}`;
}

/** What asking did, in one line under the button. */
export function askedSummary(asked: HookShowAsked, followed: boolean): string {
  const parts: string[] = [];
  if (asked.created > 0) parts.push(`Hook is looking for ${episodes(asked.created)}`);
  else if (asked.already > 0) parts.push("Those episodes were already requested");
  if (followed) parts.push(parts.length ? "and will keep the show coming" : "Hook will keep the show coming");
  return `${parts.join(" ")}.`;
}

/** A film's row once asked for: Hook's want status, as the person cares about it. */
export function wantLabel(status: string): string {
  return status === "unreleased" ? "Requested · not out yet" : "Requested";
}

/** "about 4 min left", "about 1 hr 20 min left": an estimate, and worded as one. */
export function timeLeft(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "less than a minute left";
  if (minutes < 60) return `about ${minutes} min left`;
  const rest = minutes % 60;
  return `about ${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""} left`;
}

/** The line under a request's title in its toast: where it stands, and how long is left when that is known. */
export function requestLine(progress: HookProgress): string {
  const { phase, detail, episodes: counted } = progress;
  const held = counted && counted.total > 0 ? `${counted.in_stream} of ${episodes(counted.total)} in Stream` : null;
  const left = progress.eta_seconds === null ? null : timeLeft(progress.eta_seconds);
  switch (phase) {
    case "available":
      return "Ready to watch";
    case "downloading":
      return [held ?? `Downloading · ${Math.round((progress.progress ?? 0) * 100)}%`, left ?? (held ? "downloading" : null)]
        .filter(Boolean)
        .join(" · ");
    case "finishing":
      return held ? `${held} · filing the rest` : "Downloaded · Stream is filing it";
    case "looking":
      return held ? `${held} · Hook is looking for the rest` : (detail ?? "Hook is looking for it.");
    case "unreleased":
      return detail ?? "Not out yet.";
    case "stalled":
      return held ? `${held} · the rest needs a look in Hook` : (detail ?? "This needs a look in Hook.");
  }
}

/** What a request's toast hands a show's page: the episodes that arrived, to be pointed out. */
export interface ArrivedState {
  arrived: number[];
}

/**
 * Where a request's toast opens what arrived: a film's page, or a show's at
 * the season Hook fetched, with its new episodes for the page to point out.
 */
export function arrivedLink(kind: HookRequestKind, progress: HookProgress): { to: string; state?: ArrivedState } | null {
  if (!progress.in_stream_id) return null;
  const page = `/${kind}/${progress.in_stream_id}`;
  const arrived = kind === "show" ? progress.arrived : null;
  if (!arrived) return { to: page };
  return { to: `${page}?season=${arrived.season_number}`, state: { arrived: arrived.episode_numbers } };
}

/** The episode numbers a link's state says just arrived (none, for any other way in). */
export function arrivedEpisodes(state: unknown): number[] {
  const arrived = state && typeof state === "object" ? (state as Record<string, unknown>).arrived : null;
  return Array.isArray(arrived) ? arrived.filter((number): number is number => typeof number === "number") : [];
}

/** TMDB's image URL Hook handed over, at the width it is drawn at. */
export function posterAt(url: string | null, width: 92 | 154 = 92): string | null {
  return url ? url.replace(/(image\.tmdb\.org\/t\/p\/)(w\d+|original)\//, `$1w${width}/`) : null;
}
