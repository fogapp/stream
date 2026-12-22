import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api } from "@/api/client";
import { plural } from "@/lib/format";
import { keys } from "@/lib/queryKeys";
import { heldLine } from "@/lib/creators";
import { relativeTime } from "@/lib/time";
import { Button } from "@/components/ui/Button";
import type { CreatorScan, YoutubeStatus } from "@/types";

const SCANNING_MS = 10_000;

/** Search YouTube for every creator now, one after another. */
export function ScanCreators() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: keys.youtube.status(),
    queryFn: ({ signal }) => api.get<YoutubeStatus>("/youtube", { signal }),
    refetchInterval: (query) => (query.state.data?.creators.scanning ? SCANNING_MS : false),
  });
  const scan = useMutation({
    mutationFn: () => api.post<CreatorScan>("/creators/scan"),
    onSuccess: (creators) =>
      queryClient.setQueryData<YoutubeStatus>(keys.youtube.status(), (old) => (old ? { ...old, creators } : old)),
  });
  const creators = status.data?.creators;
  if (!creators?.count) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">{scanLine(creators)}</p>
      <Button variant="secondary" size="sm" disabled={scan.isPending || creators.scanning > 0} onClick={() => scan.mutate()}>
        <Search className="h-3.5 w-3.5" aria-hidden />
        {creators.scanning > 0 ? "Scanning…" : creators.count === 1 ? "Scan now" : `Scan all ${creators.count} now`}
      </Button>
    </div>
  );
}

function scanLine({ automatic, scanning, last_scanned_at: last, held_until: held }: CreatorScan): string {
  if (held) return `${heldLine(held)} ${scanning > 0 ? `${plural(scanning, "scan")} will go on after that.` : ""}`.trim();
  if (scanning > 0) return `Scanning YouTube a little at a time, ${plural(scanning, "creator")} to go.`;
  return `Automatic scanning is ${automatic ? "on" : "off"}. ${last ? `Last scan ${relativeTime(last)}.` : "Not scanned yet."}`;
}
