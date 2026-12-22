import type { BadgeTone } from "@/components/ui/Badge";
import type { CreatorCard, CreatorChannelRule, CreatorDownload, CreatorFactSource, CreatorPlatform, CreatorRole, CreatorSince, VerdictReason } from "@/types";

/** What a link leads to. */
export const CREATOR_PLATFORM_LABELS: Record<CreatorPlatform, string> = {
  twitch: "Twitch",
  x: "X",
  bluesky: "Bluesky",
  tiktok: "TikTok",
  instagram: "Instagram",
  subreddit: "Reddit",
  fandom: "Fan wiki",
  wikipedia: "Wikipedia",
  website: "Website",
};

/** Who said a thing about a creator. */
export const CREATOR_FACT_SOURCE_LABELS: Record<CreatorFactSource, string> = {
  wikidata: "Wikidata",
  youtube: "YouTube",
  web: "Web search",
  person: "Added by you",
};

/** What a video or a channel is to them, one word on a tile. */
export const CREATOR_ROLE_LABELS: Record<CreatorRole, string> = {
  official: "Official",
  clips: "Clips",
  full_stream: "Full stream",
  guest: "Guest",
  about: "About them",
  unrelated: "Unrelated",
};

/** A group of channels, by what they are. */
export const CREATOR_CHANNEL_GROUPS: Record<CreatorRole, { title: string; hint: string }> = {
  official: { title: "Their own channels", hint: "Included unless you change it." },
  clips: { title: "Clips and edits", hint: "Channels that cut up what they make." },
  full_stream: { title: "Stream archives", hint: "Whole streams, which are only ever downloaded when you pick one." },
  guest: { title: "Seen on", hint: "Other people's channels they turned up on, going by a video or two." },
  about: { title: "Talking about them", hint: "They're the subject, not in it." },
  unrelated: { title: "Unrelated", hint: "" },
};

export const CREATOR_RULE_LABELS: Record<CreatorChannelRule, string> = {
  get: "Included",
  ask: "Ask me",
  ignore: "Ignored",
};

export const CREATOR_DOWNLOAD_LABELS: Record<CreatorDownload, string> = {
  waiting: "Waiting",
  queued: "Queued",
  downloading: "Downloading",
  done: "Downloaded",
  skipped: "Skipped",
  failed: "Couldn't download",
  removed: "Removed",
};

export const CREATOR_DOWNLOAD_TONES: Record<CreatorDownload, BadgeTone> = {
  waiting: "neutral",
  queued: "info",
  downloading: "info",
  done: "success",
  skipped: "neutral",
  failed: "danger",
  removed: "neutral",
};

export const VERDICT_OPTIONS: Record<VerdictReason, { label: string; hint: string }> = {
  good: { label: "Right", hint: "" },
  not_them: { label: "Not them", hint: "Somebody or something else" },
  only_mentioned: { label: "Only mentions them", hint: "They aren't in it" },
  poor_edit: { label: "A poor edit", hint: "It's them, badly done" },
  not_my_thing: { label: "Not my kind of thing", hint: "It's them, and I'm not interested" },
  duplicate: { label: "Seen it already", hint: "The same as another one" },
  never_this_channel: { label: "Never this channel", hint: "Nothing from here again" },
};

export const CREATOR_SINCE_LABELS: Record<CreatorSince, string> = {
  new: "Only new ones",
  month: "The last month too",
  year: "The last year too",
  all: "Everything found so far",
};

/** A YouTube video's picture, straight from YouTube: it isn't in the library yet. */
export function thumbnail(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
}

/** Their pictures are fetched just after they're looked up; give up on them after this. */
const PICTURES_MS = 60_000;

/** Still being looked up, or waiting on pictures: worth asking about again. */
export function settling(creator: Pick<CreatorCard, "identified_at" | "avatar">): boolean {
  if (creator.identified_at === null) return true;
  return creator.avatar === null && Date.now() - Date.parse(creator.identified_at) < PICTURES_MS;
}

/** YouTube asked Stream to slow down, and when it's asked again. */
export function heldLine(until: string): string {
  const at = new Date(until);
  const today = at.toDateString() === new Date().toDateString();
  const time = at.toLocaleString(undefined, { hour: "numeric", minute: "2-digit", ...(today ? {} : { weekday: "long" }) });
  return `YouTube asked Stream to slow down, so it waits until ${time}.`;
}

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** 1.4M: an audience at a glance. */
export function audience(count: number): string {
  return COMPACT.format(count);
}
