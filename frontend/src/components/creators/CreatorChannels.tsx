import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExternalLink, Star } from "lucide-react";
import { api } from "@/api/client";
import { audience, CREATOR_CHANNEL_GROUPS, CREATOR_RULE_LABELS, thumbnail } from "@/lib/creators";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/cn";
import { useSelection } from "@/hooks/useSelection";
import { RemoteAvatar } from "@/components/creators/CreatorAvatar";
import { IncludeChannels } from "@/components/creators/IncludeChannels";
import { SelectionBar } from "@/components/creators/SelectionBar";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState, QueryState } from "@/components/ui/PageState";
import { Segmented } from "@/components/ui/Segmented";
import { CREATOR_CHANNEL_RULES, CREATOR_ROLES, type CreatorChannel, type CreatorChannelRule, type CreatorRole, type CreatorSince } from "@/types";

const RULES = CREATOR_CHANNEL_RULES.map((rule) => ({ key: rule, label: CREATOR_RULE_LABELS[rule] }));
/** Long lists of one-off appearances start folded. */
const FOLD = 6;

interface Decision {
  ids: string[];
  rule: CreatorChannelRule;
  since?: CreatorSince;
}

/** Every channel they were found on, by what it is, to include or ignore. */
export function CreatorChannels({ creatorId, room, onShowVideos }: { creatorId: string; /** Bytes left of their disk budget. */ room: number; onShowVideos: (channelId: string) => void }) {
  const queryClient = useQueryClient();
  const selected = useSelection();
  const [including, setIncluding] = useState<string[] | null>(null);
  const channels = useQuery({
    queryKey: keys.creators.channels(creatorId),
    queryFn: ({ signal }) => api.get<CreatorChannel[]>(`/creators/${creatorId}/channels`, { signal }),
  });
  const decide = useMutation({
    mutationFn: ({ ids, rule, since }: Decision) => api.patch<CreatorChannel[]>(`/creators/${creatorId}/channels`, { ids, rule, since }),
    // The switch moves at once: judging what's on a big channel again takes a moment.
    onMutate: async ({ ids, rule }) => {
      const key = keys.creators.channels(creatorId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<CreatorChannel[]>(key, (was) => was?.map((channel) => (ids.includes(channel.id) ? { ...channel, rule } : channel)));
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: keys.creators.channels(creatorId) }),
    onSuccess: (rows) => {
      queryClient.setQueryData(keys.creators.channels(creatorId), rows);
      void queryClient.invalidateQueries({ queryKey: keys.creators.detail(creatorId) });
      void queryClient.invalidateQueries({ queryKey: [...keys.creators.results(creatorId), "videos"] });
    },
  });
  const prefer = useMutation({
    mutationFn: ({ id, preferred }: { id: string; preferred: boolean }) => api.patch<CreatorChannel[]>(`/creators/${creatorId}/channels/preferred`, { ids: [id], preferred }),
    onSuccess: (rows) => queryClient.setQueryData(keys.creators.channels(creatorId), rows),
  });
  // Including one downloads things, so it asks how far back first. A channel
  // that's followed already is downloaded by its own rules: nothing to ask.
  const choose = (ids: string[], rule: CreatorChannelRule) => {
    if (rule === "get" && channels.data?.some((channel) => ids.includes(channel.id) && !channel.followed)) setIncluding(ids);
    else {
      decide.mutate({ ids, rule });
      selected.clear();
    }
  };
  const decideSelected = (rule: CreatorChannelRule) => choose([...selected.ids], rule);

  return (
    <QueryState query={channels} errorMessage="Could not load the channels." empty={<EmptyState title="No channels yet" description="They show up here as they're found." />}>
      {(rows) => (
        <div className="space-y-8">
          {CREATOR_ROLES.map((role) => {
            const group = rows.filter((channel) => channel.role === role);
            return group.length === 0 ? null : (
              <Group key={role} role={role} channels={group} selected={selected} onRule={(channel, rule) => rule !== channel.rule && choose([channel.id], rule)} onPrefer={(channel) => prefer.mutate({ id: channel.id, preferred: !channel.preferred })} onShowVideos={onShowVideos} />
            );
          })}
          <SelectionBar count={selected.ids.size} noun="channel" onClear={selected.clear}>
            <Button size="sm" onClick={() => decideSelected("get")}>
              Include
            </Button>
            <Button size="sm" variant="secondary" onClick={() => decideSelected("ask")}>
              Ask me
            </Button>
            <Button size="sm" variant="secondary" onClick={() => decideSelected("ignore")}>
              Ignore
            </Button>
          </SelectionBar>
          {including ? (
            <IncludeChannels
              creatorId={creatorId}
              room={room}
              channels={rows.filter((channel) => including.includes(channel.id))}
              onClose={() => setIncluding(null)}
              onInclude={(since) => {
                decide.mutate({ ids: including, rule: "get", since });
                selected.clear();
                setIncluding(null);
              }}
            />
          ) : null}
        </div>
      )}
    </QueryState>
  );
}

function Group({
  role,
  channels,
  selected,
  onRule,
  onPrefer,
  onShowVideos,
}: {
  role: CreatorRole;
  channels: CreatorChannel[];
  selected: ReturnType<typeof useSelection>;
  onRule: (channel: CreatorChannel, rule: CreatorChannelRule) => void;
  onPrefer: (channel: CreatorChannel) => void;
  onShowVideos: (channelId: string) => void;
}) {
  const [all, setAll] = useState(false);
  const { title, hint } = CREATOR_CHANNEL_GROUPS[role];
  const folds = channels.length > FOLD + 2 && (role === "guest" || role === "about");
  const shown = folds && !all ? channels.slice(0, FOLD) : channels;
  return (
    <section aria-label={title}>
      <h2 className="font-semibold text-foreground">
        {title} <span className="font-normal text-muted">{channels.length}</span>
      </h2>
      <p className="mb-3 text-sm text-muted">{hint}</p>
      <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {shown.map((channel) => (
          <ChannelCard key={channel.id} channel={channel} selected={selected.has(channel.id)} onSelect={() => selected.toggle(channel.id)} onRule={(rule) => onRule(channel, rule)} onPrefer={() => onPrefer(channel)} onShowVideos={() => onShowVideos(channel.id)} />
        ))}
      </ul>
      {folds ? (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${channels.length}`}
        </Button>
      ) : null}
    </section>
  );
}

function ChannelCard({
  channel,
  selected,
  onSelect,
  onRule,
  onPrefer,
  onShowVideos,
}: {
  channel: CreatorChannel;
  selected: boolean;
  onSelect: () => void;
  onRule: (rule: CreatorChannelRule) => void;
  onPrefer: () => void;
  onShowVideos: () => void;
}) {
  const facts = [
    channel.subscribers ? `${audience(channel.subscribers)} subscribers` : null,
    channel.last_upload_at ? `last upload ${relativeTime(channel.last_upload_at)}` : null,
  ].filter(Boolean);
  return (
    <li className={cn("flex min-w-0 flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-3", selected && "border-primary", channel.rule === "ignore" && "opacity-60")}>
      <div className="flex items-start gap-3">
        <Checkbox checked={selected} onChange={onSelect} aria-label={`Select ${channel.title}`} className="mt-3.5" />
        <RemoteAvatar url={channel.avatar_url} className="h-11 w-11" />
        <div className="min-w-0 flex-1">
          <a href={channel.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1 text-sm font-medium text-foreground hover:text-primary">
            <span className="truncate">{channel.title}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-muted" aria-label="(opens in a new tab)" />
          </a>
          <p className="truncate text-xs text-muted">{facts.join(" · ") || "\u00a0"}</p>
          {channel.reasons.length > 0 ? <p className="line-clamp-2 text-xs text-muted">{channel.reasons.map((reason) => reason.text).join(". ")}</p> : null}
          {channel.check_error ? <p className="text-xs text-warning">Couldn&apos;t be checked last time</p> : null}
        </div>
        {channel.role === "clips" ? (
          <IconButton
            label={channel.preferred ? `Stop preferring ${channel.title}'s cuts` : `Prefer ${channel.title}'s cuts`}
            aria-pressed={channel.preferred}
            tooltip={channel.preferred ? "Their cut is kept when several have the same moment" : "Keep this editor's cut when several have the same moment"}
            onClick={onPrefer}
          >
            <Star className={cn("h-4 w-4", channel.preferred && "fill-current text-primary")} aria-hidden />
          </IconButton>
        ) : null}
      </div>
      {channel.recent.length > 0 ? (
        <div className="grid grid-cols-4 gap-1.5" aria-hidden>
          {channel.recent.map((id) => (
            <img key={id} src={thumbnail(id)} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full rounded-sm bg-surface-raised object-cover" />
          ))}
        </div>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <Segmented segments={RULES} value={channel.rule} onChange={onRule} label={`What to do with ${channel.title}`} />
        <span className="flex items-center gap-1 text-xs text-muted">
          {channel.channel_id ? (
            <Link to={`/channel/${channel.channel_id}`} className="px-2 text-primary hover:underline">
              {channel.followed ? "You follow this" : "In your library"}
            </Link>
          ) : null}
          {channel.video_count > 0 ? (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onShowVideos}>
              {plural(channel.video_count, "video")}
            </Button>
          ) : null}
        </span>
      </div>
    </li>
  );
}
