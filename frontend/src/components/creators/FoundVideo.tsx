import { ThumbsDown, ThumbsUp } from "lucide-react";
import { Link } from "react-router-dom";
import { CREATOR_DOWNLOAD_LABELS, CREATOR_DOWNLOAD_TONES, CREATOR_ROLE_LABELS, thumbnail, VERDICT_OPTIONS } from "@/lib/creators";
import { formatBytes } from "@/lib/bytes";
import { formatClock } from "@/lib/format";
import { absoluteTime, relativeTime } from "@/lib/time";
import { ActionMenu, ActionMenuItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/Badge";
import { Checkbox } from "@/components/ui/Checkbox";
import { cn } from "@/lib/cn";
import type { CreatorMoment, CreatorVideo } from "@/types";

/**
 * A video found on YouTube: its picture (press to select), what it is to
 * them, and why Stream thinks so. The title opens it on YouTube, or in
 * Stream once it's here.
 */
export function FoundVideo({ video, selected, onSelect, onGood, onBad }: { video: CreatorVideo; selected: boolean; onSelect: () => void; onGood: () => void; onBad: () => void }) {
  const why = video.reasons.map((reason) => reason.text).join(". ");
  const title = "line-clamp-2 text-sm font-medium leading-snug text-foreground hover:text-primary";
  return (
    <li className="group min-w-0">
      <label className="relative block cursor-pointer">
        <img
          src={thumbnail(video.youtube_id)}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className={cn("aspect-video w-full rounded-[var(--radius-card)] bg-surface-raised object-cover ring-1 ring-border transition group-hover:ring-2 group-hover:ring-primary", selected && "ring-2 ring-primary")}
        />
        <span className={cn("absolute left-1.5 top-1.5 flex rounded bg-background/85 p-1.5 transition [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100", selected && "[@media(hover:hover)]:opacity-100")}>
          <Checkbox checked={selected} onChange={onSelect} aria-label={`Select ${video.title}`} />
        </span>
        {video.new ? (
          <Badge tone="info" className="absolute right-1.5 top-1.5 bg-background/85">
            New
          </Badge>
        ) : null}
        {video.duration || video.short ? (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground">
            {video.duration ? formatClock(video.duration) : "Short"}
          </span>
        ) : null}
      </label>
      <div className="mt-2 flex items-start gap-1">
      <div className="min-w-0 flex-1">
        {video.video_id ? (
          <Link to={`/video/${video.video_id}`} className={title}>
            {video.title}
          </Link>
        ) : (
          <a href={video.url} target="_blank" rel="noopener noreferrer" className={title}>
            {video.title}
          </a>
        )}
        <p className="truncate text-xs text-muted">
          {video.channel.title}
          {video.published_at ? <span title={absoluteTime(video.published_at)}> · {relativeTime(video.published_at)}</span> : null}
          {video.role === "full_stream" && !video.video_id ? ` · about ${formatBytes(video.bytes)}` : null}
        </p>
        <p className="mt-1 flex flex-wrap items-start gap-1.5 text-xs text-muted">
          <Badge>{CREATOR_ROLE_LABELS[video.role]}</Badge>
          {video.video_id ? (
            <Badge tone="success">In your library</Badge>
          ) : video.download ? (
            <Badge tone={CREATOR_DOWNLOAD_TONES[video.download]}>{CREATOR_DOWNLOAD_LABELS[video.download]}</Badge>
          ) : null}
          {video.hidden_by ? <Badge>{video.hidden_by === "taste" ? "Not your kind of thing" : "Learned from you"}</Badge> : null}
          {video.verdict && video.verdict !== "good" ? <Badge>{VERDICT_OPTIONS[video.verdict].label}</Badge> : null}
          {video.judged ? null : <Badge tone="warning">Not judged yet</Badge>}
        </p>
        {video.download === "failed" && video.download_error ? <p className="mt-1 line-clamp-2 text-xs text-negative">{video.download_error}</p> : null}
        {video.moment ? <SameMoment moment={video.moment} /> : null}
        {why ? (
          <p className="mt-1 line-clamp-2 text-xs text-muted" title={why}>
            {why}
          </p>
        ) : null}
      </div>
        <ActionMenu label={`More for ${video.title}`}>
          {(close) => (
            <>
              {video.verdict === "good" ? null : (
                <ActionMenuItem
                  icon={<ThumbsUp className="h-4 w-4" aria-hidden />}
                  onSelect={() => {
                    close();
                    onGood();
                  }}
                >
                  This one&apos;s right
                </ActionMenuItem>
              )}
              <ActionMenuItem
                icon={<ThumbsDown className="h-4 w-4" aria-hidden />}
                onSelect={() => {
                  close();
                  onBad();
                }}
              >
                Bad match
              </ActionMenuItem>
            </>
          )}
        </ActionMenu>
      </div>
    </li>
  );
}

/** Who else cut this bit of the stream, and how sure that is. */
function SameMoment({ moment }: { moment: CreatorMoment }) {
  return (
    <p className="mt-1 text-xs text-muted">
      {moment.heard ? "Same moment as " : "Looks like the same moment as "}
      {moment.others.map((other, index) => (
        <span key={other.id}>
          {index > 0 ? ", " : null}
          <a href={other.url} target="_blank" rel="noopener noreferrer" title={other.title} className="text-foreground underline decoration-border underline-offset-2 hover:text-primary">
            {other.channel}
            {other.duration ? ` (${formatClock(other.duration)})` : ""}
          </a>
        </span>
      ))}
    </p>
  );
}
