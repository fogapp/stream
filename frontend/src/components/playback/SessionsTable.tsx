import { formatClock } from "@/lib/format";
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { PLAYBACK_METHOD_LABELS, PLAYBACK_METHOD_TONES, PLAYBACK_OUTCOME_LABELS, PLAYBACK_OUTCOME_TONES } from "@/lib/playback";
import { keys } from "@/lib/queryKeys";
import { toSearch } from "@/lib/tableParams";
import { absoluteTime, relativeTime } from "@/lib/time";
import { useOptimizeActions } from "@/hooks/useOptimizeActions";
import { useTableParams } from "@/hooks/useTableParams";
import { useTableStrip } from "@/hooks/useTableStrip";
import { choice, manyOf, oneOf, type UrlField } from "@/lib/tableConditions";
import { DataTable, type Column } from "@/fog-ui/fog/data-table";
import { TableFilterBar, TableFrame } from "@/fog-ui/fog/table-filter-bar";
import { useRowSelection } from "@/fog-ui/fog/table-state";
import { BulkBar } from "@/fog-ui/fog/table-toolbar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";
import { pageFooter } from "./pageFooter";
import {
  PLAYBACK_METHODS,
  PLAYBACK_OUTCOMES,
  type Page,
  type PlaybackDecisionDetail,
  type PlaybackDecisionRow,
  type PlaybackFacets,
} from "@/types";

const FILTERS = ["q", "methods", "outcomes", "profile_id", "device_id", "from"] as const;
const ARRAYS = ["methods", "outcomes"] as const;
const DEFAULT_SORT = { key: "started_at", direction: "desc" } as const;
const PER = 50;

/** "When" as the table offers it: how many days back from now. */
const SINCE = [
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
] as const;

const METHOD_OPTIONS = PLAYBACK_METHODS.map((method) => ({ value: method, label: PLAYBACK_METHOD_LABELS[method] }));
const OUTCOME_OPTIONS = PLAYBACK_OUTCOMES.map((outcome) => ({ value: outcome, label: PLAYBACK_OUTCOME_LABELS[outcome] }));

function sinceValue(from: string | null): string {
  if (!from) return "";
  const days = Math.round((Date.now() - new Date(from).getTime()) / 86_400_000);
  return SINCE.find((option) => option.value === String(days))?.value ?? "";
}

/**
 * "When" is `?from=<time>` in the URL: a pill says how many days back, or
 * the time itself when a link brought one that isn't 1, 7 or 30 days. A
 * pill left as it was keeps its time, so adding another filter doesn't
 * move it.
 */
const WHEN: UrlField = {
  field: choice("from", "When", SINCE, {
    display: (value) => SINCE.find((option) => option.value === value)?.label ?? `Since ${absoluteTime(value)}`,
  }),
  read: (params) => {
    const from = params.get("from");
    return from ? [sinceValue(from) || from] : [];
  },
  write: (values, params) => {
    const value = values.at(-1);
    const from = params.get("from");
    if (!value) return { from: null };
    if (from && value === (sinceValue(from) || from)) return { from };
    return { from: /^\d+$/.test(value) ? new Date(Date.now() - Number(value) * 86_400_000).toISOString() : value };
  },
};

function sessionFields(facets: PlaybackFacets | undefined): UrlField[] {
  return [
    manyOf(choice("outcomes", "Outcome", OUTCOME_OPTIONS)),
    manyOf(choice("methods", "Played as", METHOD_OPTIONS)),
    WHEN,
    oneOf(choice("profile_id", "Profile", facets?.profiles.map((profile) => ({ value: profile.id, label: profile.name })) ?? [])),
    oneOf(choice("device_id", "Device", facets?.devices.map((device) => ({ value: device.id, label: device.name ?? "Unnamed device" })) ?? [])),
  ];
}

/**
 * Every press of Play: why it went the way it did and how it went, a page
 * at a time, filtered and sorted on the server. Opening a row asks for the
 * rest — the decision's particulars and what the player reported.
 */
export function SessionsTable() {
  const table = useTableParams({ filters: FILTERS, arrays: ARRAYS, defaultSort: DEFAULT_SORT });
  const { act } = useOptimizeActions();
  const query = { ...table.query, per: PER };
  const sessions = useQuery({
    queryKey: keys.playbackDecisions.list(query),
    queryFn: ({ signal }) => api.get<Page<PlaybackDecisionRow>>(`/playback_decisions${toSearch(query)}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
  const facets = useQuery({ queryKey: keys.playbackDecisions.facets(), queryFn: ({ signal }) => api.get<PlaybackFacets>("/playback_decisions/facets", { signal }) });

  const rows = useMemo(() => sessions.data?.rows ?? [], [sessions.data]);
  const selection = useRowSelection(useMemo(() => rows.map((row) => row.id), [rows]));
  const files = [...new Set(rows.filter((row) => selection.selected.includes(row.id) && row.media_file).map((row) => row.media_file!.id))];
  const columns = useMemo(() => sessionColumns(), []);

  const strip = useTableStrip(table, useMemo(() => sessionFields(facets.data), [facets.data]));
  const total = sessions.data?.total;

  return (
    <TableFrame
      toolbar={
        <TableFilterBar
          {...strip}
          count={total}
          loading={sessions.isPending}
          noun="play"
          // The server stops counting at a cap: "10,000 or more plays".
          plural={sessions.data?.total_capped ? "or more plays" : "plays"}
        />
      }
      bulk={
        <BulkBar count={selection.selected.length} noun="play" onClear={selection.clear}>
          <Button size="sm" variant="secondary" disabled={files.length === 0 || act.isPending} onClick={() => act.mutate({ action: "optimize", ids: files })}>
            Optimize their files tonight
          </Button>
          <Button size="sm" variant="secondary" disabled={files.length === 0 || act.isPending} onClick={() => act.mutate({ action: "optimize", ids: files, now: true })}>
            Optimize now
          </Button>
        </BulkBar>
      }
      footer={pageFooter({ page: table.page, per: PER, total, noun: "play", onPage: table.setPage })}
    >
      {sessions.isPending ? (
        <LoadingState label="Loading plays…" />
      ) : sessions.isError ? (
        <ErrorState message="Could not load plays." onRetry={() => void sessions.refetch()} />
      ) : rows.length === 0 ? (
        table.active > 0 ? (
          <EmptyState title="No plays match" description="Try fewer filters." />
        ) : (
          <EmptyState title="Nothing played yet" description="Every press of Play shows up here with the reason behind it." />
        )
      ) : (
        <DataTable
          caption="Plays, newest first unless sorted otherwise"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          sort={table.sort}
          onSortChange={table.setSort}
          selection={{ selected: selection.selected, onChange: selection.onChange, rowLabel: (row) => `Select ${row.title ?? "this play"}` }}
          rowClassName={(row) => (row.outcome === "failed" || row.outcome === "errored" ? "bg-negative/5" : undefined)}
          detail={(row) => <SessionDetail id={row.id} />}
          card={(row) => <SessionCard row={row} />}
          cardBelow="4xl"
          stickyHeader
        />
      )}
    </TableFrame>
  );
}

function sessionColumns(): Column<PlaybackDecisionRow>[] {
  return [
    {
      key: "started_at",
      header: "Started",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (row) => <span title={absoluteTime(row.started_at)}>{relativeTime(row.started_at)}</span>,
    },
    {
      key: "title",
      header: "Title",
      sortable: true,
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{row.title ?? row.media_file?.filename ?? "Unknown"}</p>
          {row.summary ? <p className="text-xs text-muted">{row.summary}</p> : null}
        </div>
      ),
    },
    { key: "profile", header: "Profile", sortable: true, cell: (row) => row.profile?.name ?? "—" },
    { key: "device", header: "Device", sortable: true, cell: (row) => row.device.name ?? "—" },
    {
      key: "method",
      header: "Played as",
      sortable: true,
      cell: (row) => <Badge tone={PLAYBACK_METHOD_TONES[row.method]}>{PLAYBACK_METHOD_LABELS[row.method]}</Badge>,
    },
    {
      key: "startup_ms",
      header: "Start-up",
      sortable: true,
      numeric: true,
      cell: (row) => (row.startup_ms === null ? "—" : `${row.startup_ms} ms`),
    },
    { key: "stalls", header: "Stalls", sortable: true, numeric: true, cell: (row) => row.stalls || "—" },
    { key: "errors", header: "Errors", sortable: true, numeric: true, cell: (row) => row.errors || "—" },
    {
      key: "outcome",
      header: "Outcome",
      sortable: true,
      cell: (row) => <Badge tone={PLAYBACK_OUTCOME_TONES[row.outcome]}>{PLAYBACK_OUTCOME_LABELS[row.outcome]}</Badge>,
    },
  ];
}

function SessionCard({ row }: { row: PlaybackDecisionRow }) {
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={PLAYBACK_OUTCOME_TONES[row.outcome]}>{PLAYBACK_OUTCOME_LABELS[row.outcome]}</Badge>
        <Badge tone={PLAYBACK_METHOD_TONES[row.method]}>{PLAYBACK_METHOD_LABELS[row.method]}</Badge>
        <span className="font-medium text-foreground">{row.title ?? row.media_file?.filename ?? "Unknown"}</span>
      </div>
      <p className="text-muted">
        {[row.profile?.name, row.device.name, relativeTime(row.started_at), row.startup_ms === null ? null : `${row.startup_ms} ms to start`]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {row.summary ? <p className="text-foreground">{row.summary}</p> : null}
      {row.transcode_error ? <p className="text-negative">{row.transcode_error}</p> : null}
    </div>
  );
}

/** The rest of one play, asked for when its row opens. */
function SessionDetail({ id }: { id: string }) {
  const detail = useQuery({
    queryKey: keys.playbackDecisions.detail(id),
    queryFn: ({ signal }) => api.get<PlaybackDecisionDetail>(`/playback_decisions/${id}`, { signal }),
  });
  const { act } = useOptimizeActions();

  if (detail.isPending) return <LoadingState label="Loading the play…" />;
  if (detail.isError) return <ErrorState message="Could not load this play." onRetry={() => void detail.refetch()} />;
  const row = detail.data;
  const particulars = Object.entries(row.decision).filter(([, value]) => value !== null && value !== undefined);

  return (
    <div className="grid gap-6 text-sm lg:grid-cols-2">
      <div className="space-y-2">
        <p className="font-medium text-foreground">Why</p>
        {row.summary ? <p className="text-foreground">{row.summary}</p> : null}
        {row.reasons.slice(1).map((reason) => (
          <p key={reason} className="text-muted">
            Also: {reason}
          </p>
        ))}
        {row.transcode_error ? <p className="text-negative">{row.transcode_error}</p> : null}
        {row.fix_hint ? <p className="text-muted">{row.fix_hint}</p> : null}
        {particulars.length > 0 ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted">
            {particulars.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="capitalize text-foreground">{key}</dt>
                <dd className="break-all font-mono">{typeof value === "string" ? value : JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {row.media_file ? (
            <>
              <Link to={`/files/${row.media_file.id}`} className="inline-flex h-8 items-center text-sm text-primary hover:underline">
                File details
              </Link>
              {row.method === "video_transcode" ? (
                <>
                  <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ action: "optimize", ids: [row.media_file!.id] })}>
                    Optimize this file tonight
                  </Button>
                  <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ action: "optimize", ids: [row.media_file!.id], now: true })}>
                    Optimize now
                  </Button>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      <div className="space-y-2">
        <p className="font-medium text-foreground">What the player reported</p>
        {row.events.length === 0 ? (
          <p className="text-muted">Nothing.</p>
        ) : (
          <ol className="space-y-1 text-xs">
            {row.events.map((event, index) => (
              <li key={`${event.at}-${index}`} className="flex gap-3">
                <span className="w-20 shrink-0 tabular-nums text-muted" title={absoluteTime(event.at)}>
                  {event.position_seconds === null ? "" : `at ${formatClock(event.position_seconds)}`}
                </span>
                <span className={event.kind === "error" ? "font-medium text-negative" : event.kind === "stall" ? "font-medium text-warning" : "text-foreground"}>
                  {event.kind}
                </span>
                {event.message ? <span className="min-w-0 break-words text-muted">{event.message}</span> : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
