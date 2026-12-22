import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { thumbnail, VERDICT_OPTIONS } from "@/lib/creators";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { useVerdict } from "@/hooks/useVerdict";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { MutationForm } from "@/components/ui/MutationForm";
import { RadioCard } from "@/components/ui/Radio";
import { BAD_REASONS, type BadReason, type VerdictPreview } from "@/types";

/** What's wrong with these, which decides what's learned from it. */
export function BadMatch({
  creatorId,
  ids,
  title,
  onClose,
  onDone,
}: {
  creatorId: string;
  /** Found videos (CreatorVideo). */
  ids: string[];
  title: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [reason, setReason] = useState<BadReason>("not_them");
  const [others, setOthers] = useState(false);
  const single = ids.length === 1 ? ids[0] : undefined;
  const preview = useQuery({
    queryKey: keys.creators.verdictPreview(creatorId, single ?? ""),
    queryFn: ({ signal }) => api.get<VerdictPreview>(`/creators/${creatorId}/verdicts/preview?video_id=${single ?? ""}`, { signal }),
    enabled: single !== undefined,
  });
  const alike = reason === "never_this_channel" ? [] : (preview.data?.alike ?? []);
  const verdict = useVerdict(creatorId, () => {
    onClose();
    onDone?.();
  });
  const save = { ...verdict, mutate: () => verdict.mutate({ ids: [...ids, ...(others ? alike.map((video) => video.id) : [])], reason }) };
  return (
    <Dialog label="Bad match" onClose={onClose} className="max-h-[90dvh] overflow-y-auto">
      <h2 className="pr-8 text-lg font-semibold text-foreground">What&apos;s wrong with it?</h2>
      <p className="mb-4 line-clamp-2 text-sm text-muted">{title}</p>
      <MutationForm mutation={save} label="Bad match" pendingLabel="Saving…" onCancel={onClose} className="space-y-4">
        <div role="radiogroup" aria-label="What's wrong" className="grid gap-2 sm:grid-cols-2">
          {BAD_REASONS.map((each) => (
            <RadioCard key={each} name="reason" checked={reason === each} onChange={() => setReason(each)} label={VERDICT_OPTIONS[each].label} hint={VERDICT_OPTIONS[each].hint} />
          ))}
        </div>
        {reason === "never_this_channel" && preview.data ? (
          <p className="text-sm text-muted">
            {preview.data.channel.title} is ignored from now on, with the {plural(preview.data.channel.videos, "video")} found there.
          </p>
        ) : null}
        {alike.length > 0 ? (
          <div className="space-y-2">
            <Checkbox checked={others} onChange={setOthers} label={`The same goes for ${plural(alike.length, "video")} like it`} />
            <ul className="flex gap-2 overflow-x-auto pb-1">
              {alike.map((video) => (
                <li key={video.id} className="w-32 shrink-0">
                  <img src={thumbnail(video.youtube_id)} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full rounded-sm bg-surface-raised object-cover" />
                  <p className="line-clamp-2 text-xs text-muted">{video.title}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {preview.data?.downloaded ? <p className="text-sm text-warning">Its file is deleted straight away. Undo downloads it again.</p> : null}
      </MutationForm>
    </Dialog>
  );
}
