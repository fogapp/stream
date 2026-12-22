import type { ImageInfo, VideoCard } from "@/types/catalog";

/** CreatorFact::Kind: what sort of thing is known about a creator. */
export const CREATOR_FACT_KINDS = ["alias", "channel", "link", "detail", "article"] as const;

export type CreatorFactKind = (typeof CREATOR_FACT_KINDS)[number];

/** CreatorFact::Platform: where a link leads. */
export const CREATOR_PLATFORMS = ["twitch", "x", "bluesky", "tiktok", "instagram", "subreddit", "fandom", "wikipedia", "website"] as const;

export type CreatorPlatform = (typeof CREATOR_PLATFORMS)[number];

/** CreatorFact::Source: who said so. */
export const CREATOR_FACT_SOURCES = ["wikidata", "youtube", "web", "person"] as const;

export type CreatorFactSource = (typeof CREATOR_FACT_SOURCES)[number];

export interface CreatorFact {
  id: string;
  key: string;
  value: string;
  label: string | null;
  platform: CreatorPlatform | null;
  url: string | null;
  source: CreatorFactSource;
  source_url: string | null;
  edited: boolean;
  hidden: boolean;
  handle: string | null;
  avatar_url: string | null;
  snippet: string | null;
  /** Others go by this name too, so it never counts on its own. */
  shared_name: boolean;
}

/** Creators::Role: what a channel or a video is to a creator. */
export const CREATOR_ROLES = ["official", "clips", "full_stream", "guest", "about", "unrelated"] as const;

export type CreatorRole = (typeof CREATOR_ROLES)[number];

/** CreatorChannel::Rule: what happens to a new video there. */
export const CREATOR_CHANNEL_RULES = ["get", "ask", "ignore"] as const;

export type CreatorChannelRule = (typeof CREATOR_CHANNEL_RULES)[number];

/** One reason something was matched, in words a person can check. */
export interface MatchReason {
  kind: string;
  text: string;
}

/** A channel a creator was found on (app/serializers/creator_result_serializer.rb). */
export interface CreatorChannel {
  id: string;
  youtube_id: string;
  title: string;
  handle: string | null;
  avatar_url: string | null;
  subscribers: number | null;
  url: string;
  role: CreatorRole;
  rule: CreatorChannelRule;
  reasons: MatchReason[];
  /** Whose cut is kept when several have the same moment. */
  preferred: boolean;
  last_upload_at: string | null;
  video_count: number;
  /** YouTube ids of its newest videos of theirs, for pictures. */
  recent: string[];
  check_error: string | null;
  /** The library's own channel, when it has this one. */
  channel_id: string | null;
  followed: boolean;
}

/** A video a creator was found in, on YouTube. */
export interface CreatorVideo {
  id: string;
  youtube_id: string;
  title: string;
  duration: number | null;
  views: number | null;
  published_at: string | null;
  short: boolean;
  url: string;
  role: CreatorRole;
  score: number;
  reasons: MatchReason[];
  ignored: boolean;
  /** Set aside by a model trained on what people said, not by a person. */
  hidden_by: CreatorModelKind | null;
  verdict: VerdictReason | null;
  /** Between yes and no: worth asking about. */
  unsure: boolean;
  /** False while it's unsure and the household's model hasn't been asked. */
  judged: boolean;
  new: boolean;
  channel: { id: string; title: string; ignored: boolean };
  /** Other channels' cuts of the same bit of a stream; null when there's none known. */
  moment: CreatorMoment | null;
  /** The day of the stream it's from, when it says. */
  stream_on: string | null;
  /** The library's own video, when it's there already. */
  video_id: string | null;
  /** About how big it would be. */
  bytes: number;
  download: CreatorDownload | null;
  download_error: string | null;
}

export interface CreatorMoment {
  /** Their sound is the same, not just their titles. */
  heard: boolean;
  /** The one to keep first. */
  others: { id: string; title: string; channel: string; url: string; duration: number | null }[];
}

/** CreatorVerdict::Reason. */
export const BAD_REASONS = ["not_them", "only_mentioned", "poor_edit", "not_my_thing", "duplicate", "never_this_channel"] as const;

export type BadReason = (typeof BAD_REASONS)[number];
export type VerdictReason = BadReason | "good";

export interface VerdictPreview {
  channel: { title: string; videos: number };
  downloaded: boolean;
  alike: CreatorVideo[];
}

/** CreatorModel::Kind. */
export type CreatorModelKind = "match" | "taste";

export interface CreatorModel {
  kind: CreatorModelKind;
  /** Null while none is in use. */
  version: number | null;
  examples: number | null;
  right: number | null;
  right_without: number | null;
  latest: number | null;
  /** Videos it has set aside. */
  hiding: number;
  good: number;
  bad: number;
  needed: number;
  leans: { sort: string; text: string; good: boolean }[];
}

/** What Stream makes of what they sound like (Creators::Voice). */
export interface CreatorVoice {
  /** Of their own videos, that it was learned from; 0 while it isn't. */
  videos: number;
  needed: number;
  learned_at: string | null;
  last_error: string | null;
  checked: number;
  heard: number;
}

/** Creators::Learning. */
export interface CreatorLearning {
  verdicts: number;
  months: { month: string; judged: number; right: number }[];
  models: CreatorModel[];
  /** Null without think, which does the listening. */
  voice: CreatorVoice | null;
  recent: { id: string; youtube_id: string; title: string; reason: VerdictReason; at: string; file_deleted: boolean }[];
}

/** Where a video's download has got to: YoutubeDownload::State, and picked but not queued yet. */
export const CREATOR_DOWNLOADS = ["waiting", "queued", "downloading", "done", "skipped", "failed", "removed"] as const;

export type CreatorDownload = (typeof CREATOR_DOWNLOADS)[number];

/** How far back including a channel goes (Creators::Acquirer::SINCE). */
export const CREATOR_SINCES = ["new", "month", "year", "all"] as const;

export type CreatorSince = (typeof CREATOR_SINCES)[number];

export interface CreatorEstimate {
  since: CreatorSince;
  videos: number;
  bytes: number;
}

/** What a creator's downloads take of the disk they may use. */
export interface CreatorDisk {
  used: number;
  limit: number;
  /** Queued or downloading. */
  coming: number;
  /** Chosen, with no room for it yet (or no folder to put it in). */
  waiting: number;
  folder: boolean;
}

export interface CreatorGlance {
  subscribers: number | null;
  channels: number;
  videos: number;
  streams: number;
  /** In the library, to watch. */
  library: number;
  downloaded: number;
  aside: number;
  unjudged: number;
  new: number;
  /** Videos a month for the last year by role, oldest month first. */
  timeline: Partial<Record<CreatorRole, number[]>>;
}

/** Creators, as cards (app/serializers/creator_serializer.rb). */
export interface CreatorCard {
  id: string;
  name: string;
  real_name: string | null;
  avatar: ImageInfo | null;
  banner: ImageInfo | null;
  /** Null until the first look has finished. */
  identified_at: string | null;
}

/** What there is to watch of them, as far as this profile may see. */
export interface CreatorFeedCard extends CreatorCard {
  video_count: number;
  unwatched_count: number;
  latest: string | null;
  followed: boolean;
}

export interface CreatorFeed extends CreatorFeedCard {
  bio: string | null;
  bio_source_url: string | null;
  /** None for a kid. */
  links: CreatorFact[];
  roles: Partial<Record<CreatorRole, number>>;
}

/** A library video in a creator's feed. */
export interface CreatorFeedVideo extends VideoCard {
  role: CreatorRole;
  /** What was found (CreatorVideo), to say it's a bad match. */
  found_id: string;
}

export interface CreatorListCard extends CreatorFeedCard {
  new_count: number;
}

export interface CreatorDetail extends CreatorCard {
  bio: string | null;
  bio_source_url: string | null;
  wikidata_id: string | null;
  locked_fields: string[];
  identify_error: string | null;
  /** Null until YouTube has been searched for them once. */
  discovered_at: string | null;
  /** Somebody asked for a scan that hasn't finished. */
  scanning: boolean;
  /** YouTube asked Stream to slow down: it goes on after this. */
  held_until: string | null;
  scans_automatically: boolean;
  discover_error: string | null;
  glance: CreatorGlance;
  disk: CreatorDisk;
  disk_budget_gb: number;
  get_shorts: boolean;
  around: { people: { name: string; url: string; videos: number }[]; topics: { name: string; videos: number }[] };
  facts: Record<CreatorFactKind, CreatorFact[]>;
}

/** Someone a search might have meant. */
export interface CreatorCandidate {
  name: string;
  description: string | null;
  aliases: string[];
  wikidata_id: string | null;
  avatar_url: string | null;
  /** Set when they're already followed. */
  creator_id: string | null;
  channels: { youtube_id: string; title: string; handle: string | null; subscribers: number | null }[];
}

export interface CreatorSearch {
  candidates: CreatorCandidate[];
  problems: string[];
}
