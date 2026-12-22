import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { formatBytes } from "@/lib/bytes";
import { CREATOR_SINCE_LABELS } from "@/lib/creators";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { QueryState } from "@/components/ui/PageState";
import { RadioCard } from "@/components/ui/Radio";
import type { CreatorChannel, CreatorEstimate, CreatorSince } from "@/types";

/** Downloading from a channel from now on: how far back to go as well, and what that takes. */
export function IncludeChannels({
  creatorId,
  channels,
  room,
  onInclude,
  onClose,
}: {
  creatorId: string;
  channels: CreatorChannel[];
  room: number;
  onInclude: (since: CreatorSince) => void;
  onClose: () => void;
}) {
  const [since, setSince] = useState<CreatorSince>("new");
  const ids = channels.map((channel) => channel.id);
  const estimate = useQuery({
    queryKey: keys.creators.estimate(creatorId, ids),
    queryFn: ({ signal }) => api.get<CreatorEstimate[]>(`/creators/${creatorId}/estimate?${new URLSearchParams(ids.map((id) => ["ids[]", id])).toString()}`, { signal }),
  });
  const title = channels.length === 1 ? `Include ${channels[0]?.title}` : `Include ${channels.length} channels`;
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="mb-1 pr-8 text-lg font-semibold text-foreground">{title}</h2>
      <p className="mb-4 text-sm text-muted">New videos of theirs are downloaded from now on. Full streams still wait for you to pick them.</p>
      <QueryState query={estimate} errorMessage="Couldn't work out how much there is.">
        {(choices) => (
          <div className="space-y-2" role="radiogroup" aria-label="How far back">
            {choices.map((choice) => (
              <RadioCard
                key={choice.since}
                name="since"
                checked={since === choice.since}
                onChange={() => setSince(choice.since)}
                label={CREATOR_SINCE_LABELS[choice.since]}
                hint={choice.since === "new" ? "Nothing to download yet" : choice.videos === 0 ? "Nothing more" : `${plural(choice.videos, "video")}, about ${formatBytes(choice.bytes)}`}
              />
            ))}
            {(choices.find((choice) => choice.since === since)?.bytes ?? 0) > room ? (
              <p className="text-sm text-warning">That&apos;s more than the {formatBytes(room)} they have left. The newest come first, and the rest wait for room.</p>
            ) : null}
          </div>
        )}
      </QueryState>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!estimate.isSuccess} onClick={() => onInclude(since)}>
          Include
        </Button>
      </div>
    </Dialog>
  );
}
