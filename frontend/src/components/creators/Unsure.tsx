import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { api } from "@/api/client";
import { thumbnail } from "@/lib/creators";
import { keys } from "@/lib/queryKeys";
import { useVerdict } from "@/hooks/useVerdict";
import { BadMatch } from "@/components/creators/BadMatch";
import { Button } from "@/components/ui/Button";
import type { CreatorVideo } from "@/types";

const ASKED = { section: "videos", sort: "unsure", per: "6" };

/** The few it would learn the most from, a press each. Gone when it's sure of everything. */
export function Unsure({ creatorId, name }: { creatorId: string; name: string }) {
  const [bad, setBad] = useState<CreatorVideo | null>(null);
  const verdict = useVerdict(creatorId);
  const videos = useQuery({
    queryKey: keys.creators.videos(creatorId, ASKED),
    queryFn: ({ signal }) => api.get<CreatorVideo[]>(`/creators/${creatorId}/videos?${new URLSearchParams(ASKED).toString()}`, { signal }),
  });
  // Quiet when it fails: the list under it says so.
  const asking = videos.data?.filter((video) => video.verdict === null && video.unsure) ?? [];
  if (asking.length === 0) return null;
  return (
    <section aria-label="Help it learn" className="space-y-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div>
        <h2 className="font-semibold text-foreground">Are these good ones for {name}?</h2>
        <p className="text-sm text-muted">Stream isn&apos;t sure it&apos;s them, or that you&apos;d want it. What you say teaches it about the rest.</p>
      </div>
      <ul className="flex gap-4 overflow-x-auto pb-1">
        {asking.map((video) => (
          <li key={video.id} className="flex w-52 shrink-0 flex-col gap-1.5">
            <a href={video.url} target="_blank" rel="noopener noreferrer" className="space-y-1.5 text-sm font-medium leading-snug text-foreground hover:text-primary">
              <img src={thumbnail(video.youtube_id)} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full rounded-[var(--radius-control)] bg-surface-raised object-cover" />
              <span className="line-clamp-2">{video.title}</span>
            </a>
            <p className="truncate text-xs text-muted">{video.channel.title}</p>
            <div className="mt-auto flex gap-2">
              <Button size="sm" variant="secondary" className="flex-1" disabled={verdict.isPending} aria-label={`Yes, ${video.title} is right`} onClick={() => verdict.mutate({ ids: [video.id], reason: "good" })}>
                <Check className="h-4 w-4" aria-hidden /> Yes
              </Button>
              <Button size="sm" variant="secondary" className="flex-1" aria-label={`${video.title} is a bad match`} onClick={() => setBad(video)}>
                <X className="h-4 w-4" aria-hidden /> No
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {bad ? <BadMatch creatorId={creatorId} ids={[bad.id]} title={bad.title} onClose={() => setBad(null)} /> : null}
    </section>
  );
}
