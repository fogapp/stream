import { Bell, BellOff, Info, PictureInPicture2, Play, Radio } from "lucide-react";
import { AiringDetails } from "@/components/live/AiringDetails";
import { Button, RouteButton } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { airingTitlePath } from "@/lib/live";
import type { Airing, Station } from "@/types";

/**
 * A program chosen in the guide (PROPOSAL §7.7): watch its channel if it's
 * on, be reminded if it's to come, or — it's the household's own library —
 * watch it now from the start.
 */
export function AiringSheet({
  airing,
  station,
  timeZone,
  now,
  onTune,
  onPip,
  onRemind,
  onClose,
}: {
  airing: Airing;
  station: Station;
  timeZone: string;
  now: number;
  onTune: () => void;
  /** While something else plays: the channel in the inset over it (picture in picture). */
  onPip?: () => void;
  onRemind: (remind: boolean) => void;
  onClose: () => void;
}) {
  // A stream's channel: the stream is always on, and there's nothing to be
  // reminded of. A game on a scheduled channel is a stream too, in its slot.
  const stream = airing.kind === "live_stream";
  const always = Boolean(station.live_stream_id);
  const onNow = always || (Date.parse(airing.starts_at) <= now && Date.parse(airing.ends_at) > now);
  const upcoming = !always && Date.parse(airing.starts_at) > now;
  const titlePath = airingTitlePath(airing);
  const titleLabel = airing.kind === "movie" ? "About the film" : airing.kind === "video" ? "About the channel" : "About the show";
  return (
    <Dialog label={`${airing.title}${airing.subtitle ? `, ${airing.subtitle}` : ""}`} onClose={onClose} className="max-w-xl">
      <div className="space-y-5 pt-6">
        <AiringDetails airing={airing} station={station} timeZone={timeZone} />
        <div className="flex flex-wrap gap-2">
          {onNow ? (
            <Button data-tv onClick={onTune}>
              <Radio className="h-4 w-4" aria-hidden />
              Watch channel {station.number}
            </Button>
          ) : null}
          {onNow && onPip ? (
            <Button variant="secondary" onClick={onPip}>
              <PictureInPicture2 className="h-4 w-4" aria-hidden />
              Picture in picture
            </Button>
          ) : null}
          {upcoming ? (
            <Button data-tv variant={airing.reminded ? "secondary" : "primary"} onClick={() => onRemind(!airing.reminded)}>
              {airing.reminded ? <BellOff className="h-4 w-4" aria-hidden /> : <Bell className="h-4 w-4" aria-hidden />}
              {airing.reminded ? "Don't remind me" : "Remind me"}
            </Button>
          ) : null}
          {stream && !onNow ? null : (
            <RouteButton data-tv to={stream ? `/stream/${airing.playable_id}` : `/watch/${airing.kind}/${airing.playable_id}?from=start`} variant="secondary">
              <Play className="h-4 w-4" aria-hidden />
              {stream ? "Watch on its own" : "Watch now from the start"}
            </RouteButton>
          )}
          {titlePath ? (
            <RouteButton to={titlePath} variant="ghost">
              <Info className="h-4 w-4" aria-hidden />
              {titleLabel}
            </RouteButton>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
