import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { usePlayback } from "@/hooks/usePlayback";
import { useVerdict } from "@/hooks/useVerdict";
import { BadMatch } from "@/components/creators/BadMatch";
import { Button } from "@/components/ui/Button";
import type { VideoDetail } from "@/types";

/** Under a video found for a creator: whose it is, and whether it should have been. */
export function CreatorMatch({ creator, video }: { creator: VideoDetail["creators"][number]; video: VideoDetail }) {
  const navigate = useNavigate();
  const { current, close } = usePlayback();
  const verdict = useVerdict(creator.id);
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
      <span>
        Found for{" "}
        <Link to={`/creator/${creator.id}`} className="font-medium text-foreground hover:text-primary">
          {creator.name}
        </Link>
      </span>
      {creator.verdict === "good" ? (
        <span>You said it&apos;s right</span>
      ) : (
        <Button variant="ghost" size="sm" disabled={verdict.isPending} onClick={() => verdict.mutate({ ids: [creator.found_id], reason: "good" })}>
          <ThumbsUp className="h-4 w-4" aria-hidden /> Good one
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
        <ThumbsDown className="h-4 w-4" aria-hidden /> Bad match
      </Button>
      {asking ? (
        <BadMatch
          creatorId={creator.id}
          ids={[creator.found_id]}
          title={video.title}
          onClose={() => setAsking(false)}
          onDone={() => {
            // Its file may be gone: stop it, and go where the rest are.
            if (current?.id === video.id) close();
            navigate(`/creator/${creator.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
