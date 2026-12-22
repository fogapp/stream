import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Pencil, RefreshCw, Search, Trash2 } from "lucide-react";
import { api } from "@/api/client";
import { heldLine, settling } from "@/lib/creators";
import { creatorFeedQuery } from "@/lib/queries";
import { keys } from "@/lib/queryKeys";
import { relativeTime } from "@/lib/time";
import { useRunsCreators } from "@/hooks/useRunsCreators";
import { AroundThem } from "@/components/creators/AroundThem";
import { CreatorChannels } from "@/components/creators/CreatorChannels";
import { CreatorDisk } from "@/components/creators/CreatorDisk";
import { CreatorFacts } from "@/components/creators/CreatorFacts";
import { CreatorGlance } from "@/components/creators/CreatorGlance";
import { CreatorLearning } from "@/components/creators/CreatorLearning";
import { CreatorHeader } from "@/components/creators/CreatorHeader";
import { CreatorVideos } from "@/components/creators/CreatorVideos";
import { Unsure } from "@/components/creators/Unsure";
import { EditCreator } from "@/components/creators/EditCreator";
import { FollowCreator } from "@/components/creators/FollowCreator";
import { WatchCreator } from "@/components/creators/WatchCreator";
import { ActionMenu, ActionMenuItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { QueryState } from "@/components/ui/PageState";
import { TabList, TabPanel, Tabs } from "@/components/ui/Tabs";
import type { CreatorChannel, CreatorDetail as Creator } from "@/types";

/** How often to look while they're still being looked up. */
const LOOKING_MS = 3000;

/** Slower once it's only the search across YouTube that's still going. */
const SEARCHING_MS = 10_000;
/** Long enough on the page to have seen what's new. */
const SEEN_MS = 5000;

const TABS = ["watch", "videos", "streams", "channels", "about", "learning", "aside"] as const;
type Tab = (typeof TABS)[number];

/** One creator's page (PROPOSAL §5.6): who they are, where to find them, and everything found. */
export function CreatorDetail() {
  const { id = "" } = useParams();
  return useRunsCreators() ? <RunPage id={id} /> : <WatchPage id={id} />;
}

/** For whoever finds and chooses their videos. */
function RunPage({ id }: { id: string }) {
  const creator = useQuery({
    queryKey: keys.creators.detail(id),
    queryFn: ({ signal }) => api.get<Creator>(`/creators/${id}`, { signal }),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      if (settling(data)) return LOOKING_MS;
      return data.scanning || (data.discovered_at === null && data.scans_automatically) || data.disk.coming > 0 ? SEARCHING_MS : false;
    },
  });
  return (
    <QueryState query={creator} errorMessage="Could not load this creator.">
      {(who) => <Page creator={who} />}
    </QueryState>
  );
}

function Page({ creator }: { creator: Creator }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<"edit" | "remove" | null>(null);
  const refresh = useMutation({
    mutationFn: () => api.post(`/creators/${creator.id}/refresh`),
    meta: { successMessage: "Looking them up again" },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/creators/${creator.id}`),
    onSuccess: () => {
      navigate("/creators");
      void queryClient.invalidateQueries({ queryKey: keys.creators.list() });
    },
  });
  const discover = useMutation({
    mutationFn: () => api.post(`/creators/${creator.id}/discover`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.creators.detail(creator.id) }),
  });
  useMarkSeen(creator);

  return (
    <CreatorHeader
      creator={creator}
      links={creator.facts.link}
      actions={
        <>
            <FollowCreator creatorId={creator.id} name={creator.name} />
            <Button variant="secondary" size="sm" disabled={discover.isPending || creator.scanning} onClick={() => discover.mutate()}>
              <Search className="h-3.5 w-3.5" aria-hidden />
              {creator.scanning ? "Scanning…" : "Scan now"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setOpen("edit")}>
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              Edit
            </Button>
            <ActionMenu label={`More for ${creator.name}`} className="border border-border">
              {(close) => (
                <>
                  <ActionMenuItem
                    icon={<RefreshCw className="h-4 w-4" aria-hidden />}
                    onSelect={() => {
                      close();
                      refresh.mutate();
                    }}
                  >
                    Look them up again
                  </ActionMenuItem>
                  <ActionMenuItem
                    icon={<Trash2 className="h-4 w-4" aria-hidden />}
                    onSelect={() => {
                      close();
                      setOpen("remove");
                    }}
                  >
                    Remove creator
                  </ActionMenuItem>
                </>
              )}
            </ActionMenu>
        </>
      }
    >
        {creator.identify_error ? (
          <p className="text-sm text-warning">The last look was missing something. {creator.identify_error}{creator.scans_automatically ? " Stream tries again tomorrow." : ""}</p>
        ) : null}
        {creator.discover_error ? <p className="text-sm text-warning">The last search was missing something. {creator.discover_error}</p> : null}
        <ScanNote creator={creator} />
        <CreatorGlance creator={creator} />
        <CreatorDisk disk={creator.disk} />
        <Results creator={creator} />
      {open === "edit" ? <EditCreator creator={creator} onClose={() => setOpen(null)} /> : null}
      {open === "remove" ? (
        <Dialog label={`Remove ${creator.name}`} onClose={() => setOpen(null)}>
          <h2 className="pr-8 text-lg font-semibold text-foreground">Remove {creator.name}?</h2>
          <p className="mt-2 text-sm text-muted">
            Everything found out about them goes, with your corrections. Channels you follow and videos you have stay as they are.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(null)}>
              Keep
            </Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </Button>
          </div>
        </Dialog>
      ) : null}
    </CreatorHeader>
  );
}

/** How the search across YouTube stands, when there's something to say. */
function ScanNote({ creator }: { creator: Creator }) {
  const first = creator.discovered_at === null;
  if (creator.scanning || (first && creator.scans_automatically)) {
    if (creator.held_until) return <p className="text-sm text-warning">{heldLine(creator.held_until)} The scan goes on after that.</p>;
    return (
      <p className="text-sm text-muted">
        Searching YouTube for them. What&apos;s found shows up as it&apos;s found{first ? "; the first time can take half an hour, a little at a time" : ""}.
      </p>
    );
  }
  if (first) return <p className="text-sm text-muted">Not searched for yet. Automatic scanning is off, so choose Scan now to look for their videos.</p>;
  return creator.scans_automatically ? null : <p className="text-sm text-muted">Last scanned {relativeTime(creator.discovered_at ?? "")}. Automatic scanning is off.</p>;
}

/** For whoever's only watching: who they are, and what there is of them. */
function WatchPage({ id }: { id: string }) {
  const feed = useQuery(creatorFeedQuery(id));
  return (
    <QueryState query={feed} errorMessage="Could not load this creator.">
      {(creator) => (
        <CreatorHeader creator={creator} links={creator.links} actions={<FollowCreator creatorId={creator.id} name={creator.name} />}>
          <WatchCreator creatorId={creator.id} name={creator.name} />
        </CreatorHeader>
      )}
    </QueryState>
  );
}

/** Everything found, by what you'd do with it. */
function Results({ creator }: { creator: Creator }) {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const asked = params.get("tab");
  const active: Tab = TABS.find((tab) => tab === asked) ?? (creator.glance.library > 0 ? "watch" : "videos");
  const go = (tab: Tab, filters: Record<string, string> = {}) => setParams({ tab, ...filters }, { replace: true });
  const { glance } = creator;
  const counted = (label: string, count: number) => (count > 0 ? `${label} ${count.toLocaleString()}` : label);
  const channelId = params.get("channel_id");
  const channelTitle = queryClient.getQueryData<CreatorChannel[]>(keys.creators.channels(creator.id))?.find((channel) => channel.id === channelId)?.title;
  return (
    <Tabs active={active} onChange={(tab) => go(tab)}>
      <div className="mb-5 border-b border-border">
        <TabList
          label={`What was found for ${creator.name}`}
          active={active}
          tabs={[
            { key: "watch", label: counted("Watch", glance.library) },
            { key: "videos", label: counted("Found", glance.videos) },
            { key: "streams", label: counted("Full streams", glance.streams) },
            { key: "channels", label: counted("Channels", glance.channels) },
            { key: "about", label: "About" },
            { key: "learning", label: "Learning" },
            { key: "aside", label: counted("Ignored", glance.aside) },
          ]}
        />
      </div>
      <TabPanel value="watch">
        <WatchCreator creatorId={creator.id} name={creator.name} />
      </TabPanel>
      <TabPanel value="videos" className="space-y-6">
        <Unsure creatorId={creator.id} name={creator.name} />
        <CreatorVideos creatorId={creator.id} section="videos" channelTitle={channelTitle} />
      </TabPanel>
      <TabPanel value="streams" className="space-y-4">
        <p className="text-sm text-muted">Three hours or longer. None of these is downloaded unless you pick it.</p>
        <CreatorVideos creatorId={creator.id} section="streams" channelTitle={channelTitle} />
      </TabPanel>
      <TabPanel value="channels">
        <CreatorChannels creatorId={creator.id} room={creator.disk.limit - creator.disk.used} onShowVideos={(id) => go("videos", { channel_id: id })} />
      </TabPanel>
      <TabPanel value="about" className="space-y-10">
        <CreatorFacts creator={creator} />
        <AroundThem around={creator.around} name={creator.name} />
      </TabPanel>
      <TabPanel value="learning">
        <CreatorLearning creatorId={creator.id} />
      </TabPanel>
      <TabPanel value="aside">
        <CreatorVideos creatorId={creator.id} section="aside" channelTitle={channelTitle} />
      </TabPanel>
    </Tabs>
  );
}

/** After a moment on the page, what's on it stops being new; the badges stay until it's left. */
function useMarkSeen({ id, discovered_at: discovered }: Creator) {
  useEffect(() => {
    if (discovered === null) return;
    const timer = setTimeout(() => void api.post(`/creators/${id}/seen`).catch(() => undefined), SEEN_MS);
    return () => clearTimeout(timer);
  }, [id, discovered]);
}
