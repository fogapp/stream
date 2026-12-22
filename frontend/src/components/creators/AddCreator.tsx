import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Search, X } from "lucide-react";
import { api } from "@/api/client";
import { audience } from "@/lib/creators";
import { keys } from "@/lib/queryKeys";
import { useFormMutation } from "@/hooks/useFormMutation";
import { RemoteAvatar } from "@/components/creators/CreatorAvatar";
import { Badge } from "@/components/ui/Badge";
import { Button, RouteButton } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { FormError } from "@/components/ui/Form";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { EmptyState, LoadingState } from "@/components/ui/PageState";
import type { CreatorCandidate, CreatorDetail, CreatorSearch } from "@/types";

/**
 * Add creator (PROPOSAL §5.6): a name or a channel link, then who that is,
 * picked by a person. Stream looks up the rest after.
 */
export function AddCreator({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const search = useFormMutation({
    fallback: "Couldn't look them up.",
    mutationFn: () => api.post<CreatorSearch>("/creators/search", { q: q.trim() }),
  });
  const add = useFormMutation<CreatorDetail, CreatorCandidate>({
    fallback: "Couldn't add them.",
    mutationFn: (who) =>
      api.post<CreatorDetail>("/creators", { name: who.name, wikidata_id: who.wikidata_id, channel_ids: who.channels.map((channel) => channel.youtube_id) }),
    onSuccess: (creator) => {
      void queryClient.invalidateQueries({ queryKey: keys.creators.all });
      onDone();
      navigate(`/creator/${creator.id}`);
    },
  });
  const answer = search.data;

  return (
    <Card>
      <CardHeader
        title="Add a creator"
        description="Someone whose videos you want, whichever channels they're on."
        actions={
          <IconButton label="Close" onClick={onDone}>
            <X className="h-4 w-4" aria-hidden />
          </IconButton>
        }
      />
      <CardBody className="space-y-5">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (q.trim()) search.mutate();
          }}
        >
          <div className="flex-1">
            <Input
              aria-label="Name or channel link"
              placeholder="A name, or a link to their YouTube channel"
              value={q}
              autoFocus
              onChange={(event) => {
                setQ(event.target.value);
                search.reset();
              }}
              icon={<Search className="h-4 w-4" aria-hidden />}
            />
          </div>
          <Button type="submit" disabled={!q.trim() || search.isPending}>
            {search.isPending ? "Looking…" : "Find them"}
          </Button>
        </form>
        <FormError message={search.errorMessage ?? add.errorMessage} />
        {search.isPending ? <LoadingState label="Asking YouTube and Wikidata…" /> : null}
        {answer?.problems.map((problem) => (
          <p key={problem} className="text-sm text-warning">
            {problem}
          </p>
        ))}
        {answer && answer.candidates.length === 0 ? (
          <EmptyState title="Nobody found" description="Try the name they use online, or paste a link to their channel." />
        ) : null}
        {answer && answer.candidates.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">Which one is it?</p>
            <ul className="grid gap-3 lg:grid-cols-2">
              {answer.candidates.map((who) => (
                <Candidate
                  key={who.wikidata_id ?? who.channels[0]?.youtube_id}
                  who={who}
                  adding={add.isPending && add.variables === who}
                  disabled={add.isPending}
                  onPick={() => add.mutate(who)}
                />
              ))}
            </ul>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Candidate({ who, adding, disabled, onPick }: { who: CreatorCandidate; adding: boolean; disabled: boolean; onPick: () => void }) {
  const others = who.aliases.filter((alias) => alias.toLowerCase() !== who.name.toLowerCase());
  return (
    <li className="flex gap-3 rounded-[var(--radius-card)] border border-border p-3">
      <RemoteAvatar url={who.avatar_url} className="h-14 w-14" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
          <span className="truncate">{who.name}</span>
          {who.wikidata_id ? null : <Badge>Channel only</Badge>}
        </p>
        {who.description ? <p className="line-clamp-2 text-sm text-muted">{who.description}</p> : null}
        {others.length > 0 ? <p className="mt-1 truncate text-xs text-muted">Also {others.join(", ")}</p> : null}
        {who.channels.length > 0 ? (
          <p className="mt-1 line-clamp-2 text-xs text-muted">
            {who.channels.map((channel) => (channel.subscribers ? `${channel.title} (${audience(channel.subscribers)})` : channel.title)).join(" · ")}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 self-center">
        {who.creator_id ? (
          <RouteButton to={`/creator/${who.creator_id}`} variant="secondary" size="sm">
            Open
          </RouteButton>
        ) : (
          <Button size="sm" variant="secondary" disabled={disabled} onClick={onPick} aria-label={`Add ${who.name}`}>
            {adding ? "Adding…" : "Add"}
          </Button>
        )}
      </div>
    </li>
  );
}
