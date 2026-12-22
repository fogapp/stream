import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { VERDICT_OPTIONS } from "@/lib/creators";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { relativeTime } from "@/lib/time";
import { useUndoVerdict } from "@/hooks/useVerdict";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, QueryState } from "@/components/ui/PageState";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { CreatorLearning as Learning, CreatorModel, CreatorModelKind, CreatorVoice } from "@/types";

const MODELS: Record<CreatorModelKind, { title: string; good: string; bad: string; without: string }> = {
  match: { title: "Telling whether it's them", good: "is them", bad: "isn't", without: "the evidence alone gets" },
  taste: { title: "Your kind of thing", good: "you like", bad: "you don't", without: "without it Stream gets" },
};

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** How well Stream does at this creator, and what it has made of what people said. */
export function CreatorLearning({ creatorId }: { creatorId: string }) {
  const undo = useUndoVerdict(creatorId);
  const learning = useQuery({
    queryKey: keys.creators.learning(creatorId),
    queryFn: ({ signal }) => api.get<Learning>(`/creators/${creatorId}/verdicts`, { signal }),
  });
  return (
    <QueryState query={learning} errorMessage="Could not load what it has learned.">
      {(data) =>
        data.verdicts === 0 ? (
          <div className="space-y-8">
            <EmptyState title="Nothing to learn from yet" description="Say a video is a bad match, or right, and Stream gets better at finding the rest." />
            {data.voice ? <Voice voice={data.voice} /> : null}
          </div>
        ) : (
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            <section aria-label="How often it was right" className="min-w-0 space-y-3">
              <h2 className="font-semibold text-foreground">How often it was right</h2>
              <p className="text-sm text-muted">What Stream thought of each video before you said, against what you said.</p>
              <ul className="space-y-2">
                {data.months.map(({ month, judged, right }) => (
                  <li key={month} className="flex items-center gap-3 text-sm">
                    <span className="w-24 shrink-0 text-muted">{monthName(month)}</span>
                    <ProgressBar value={right / judged} label={`Right in ${monthName(month)}`} />
                    <span className="w-28 shrink-0 text-right tabular-nums text-foreground">
                      {right} of {judged}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <div className="min-w-0 space-y-8">
              {data.models.map((model) => (
                <Model key={model.kind} model={model} />
              ))}
              {data.voice ? <Voice voice={data.voice} /> : null}
            </div>
            <section aria-label="What you said" className="min-w-0 lg:col-span-2">
              <h2 className="mb-2 font-semibold text-foreground">What you said</h2>
              <ul className="divide-y divide-border">
                {data.recent.map((verdict) => (
                  <li key={verdict.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-foreground">{verdict.title}</span>
                      <span className="text-xs text-muted">
                        {relativeTime(verdict.at)}
                        {verdict.file_deleted ? " · its file was deleted" : ""}
                      </span>
                    </span>
                    <Badge tone={verdict.reason === "good" ? "success" : "neutral"}>{VERDICT_OPTIONS[verdict.reason].label}</Badge>
                    <Button size="sm" variant="ghost" disabled={undo.isPending} aria-label={`Undo what you said about ${verdict.title}`} onClick={() => undo.mutate(verdict.id)}>
                      Undo
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )
      }
    </QueryState>
  );
}

function Model({ model }: { model: CreatorModel }) {
  const words = MODELS[model.kind];
  const missing = [
    model.good < model.needed ? `${model.needed - model.good} more it got right` : null,
    model.bad < model.needed ? plural(model.needed - model.bad, "more bad one", "more bad ones") : null,
  ].filter(Boolean);
  return (
    <section aria-label={words.title} className="space-y-2">
      <h2 className="font-semibold text-foreground">{words.title}</h2>
      {model.version !== null && model.right !== null && model.right_without !== null ? (
        <p className="text-sm text-muted">
          Version {model.version}, from {plural(model.examples ?? 0, "video")}. On ones it hadn&apos;t seen it&apos;s right <span className="font-medium text-foreground">{percent(model.right)}</span> of the time;{" "}
          {words.without} {percent(model.right_without)}.
          {model.hiding > 0 ? (
            <>
              {" "}
              It has set aside{" "}
              <Link to="?tab=aside" className="text-primary hover:underline">
                {plural(model.hiding, "video")}
              </Link>
              .
            </>
          ) : null}
        </p>
      ) : missing.length > 0 ? (
        <p className="text-sm text-muted">Needs {missing.join(" and ")} before it can learn anything.</p>
      ) : (
        <p className="text-sm text-muted">Tried, and not used: it wasn&apos;t clearly better than what Stream does already. It tries again as you say more.</p>
      )}
      {model.leans.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {model.leans.map((lean) => (
            <li key={`${lean.sort}:${lean.text}`}>
              <Badge tone={lean.good ? "success" : "danger"}>
                {lean.sort === "word" ? `“${lean.text}”` : lean.text} {lean.good ? words.good : words.bad}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Voice({ voice }: { voice: CreatorVoice }) {
  return (
    <section aria-label="Their voice" className="space-y-2">
      <h2 className="font-semibold text-foreground">Their voice</h2>
      <p className="text-sm text-muted">
        {voice.videos > 0
          ? `Learned from ${plural(voice.videos, "video")} of their own. ${
              voice.checked > 0 ? `Listened to ${plural(voice.checked, "video")} Stream wasn't sure of, and heard them in ${voice.heard}.` : "It listens for them in videos it isn't sure of."
            } Not hearing them never counts against a video.`
          : `Needs at least ${voice.needed} of their own videos in your library to learn what they sound like.`}
      </p>
      {voice.last_error ? <p className="text-sm text-warning">Last time it stopped early: {voice.last_error}</p> : null}
    </section>
  );
}

function monthName(month: string): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}
