import { useMemo, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { api } from "@/api/client";
import { formatBytes } from "@/lib/bytes";
import { OPTIMIZED_REASON_LABELS, OPTIMIZED_STATE_LABELS, OPTIMIZED_STATE_TONES, formatDuration } from "@/lib/optimized";
import { keys } from "@/lib/queryKeys";
import { toSearch, type ApiQuery } from "@/lib/tableParams";
import { absoluteTime, relativeTime, untilTime } from "@/lib/time";
import { useOptimizeActions } from "@/hooks/useOptimizeActions";
import { DataTable, type Column } from "@/fog-ui/fog/data-table";
import { useRowSelection } from "@/fog-ui/fog/table-state";
import { BulkBar } from "@/fog-ui/fog/table-toolbar";
import { TableFilterBar, TableFrame } from "@/fog-ui/fog/table-filter-bar";
import { useTableParams, type TableParams } from "@/hooks/useTableParams";
import { useTableStrip } from "@/hooks/useTableStrip";
import { choice, manyOf, oneOf, type UrlField } from "@/lib/tableConditions";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { OptimizedStatus } from "./OptimizedStatus";
import { pageFooter } from "./pageFooter";
import { OPTIMIZED_REASONS, type OptimizeAction, type OptimizedVersionTableRow, type Page } from "@/types";
import { plural } from "@/lib/format";

const PER = 50;
const REASON_OPTIONS = OPTIMIZED_REASONS.map((reason) => ({ value: reason, label: OPTIMIZED_REASON_LABELS[reason] }));

const QUEUE_FILTERS = ["q", "reasons", "interrupted"] as const;
const QUEUE_ARRAYS = ["reasons"] as const;
const QUEUE_SORT = { key: "queue", direction: "asc" } as const;
const QUEUE_STATES = ["encoding", "queued"] as const;

const DONE_FILTERS = ["q", "states", "reasons", "unplayed_days"] as const;
const DONE_ARRAYS = ["states", "reasons"] as const;
const DONE_SORT = { key: "finished_at", direction: "desc" } as const;
const DONE_STATES = ["ready", "failed", "skipped"] as const;
const DONE_STATE_OPTIONS = DONE_STATES.map((state) => ({ value: state, label: OPTIMIZED_STATE_LABELS[state] }));

const QUEUE_FIELDS: UrlField[] = [
  manyOf(choice("reasons", "Why it's queued", REASON_OPTIONS)),
  oneOf(choice("interrupted", "Progress", [{ value: "true", label: "Stopped part way" }])),
];

const DONE_FIELDS: UrlField[] = [
  manyOf(choice("states", "State", DONE_STATE_OPTIONS)),
  manyOf(choice("reasons", "Why it was made", REASON_OPTIONS)),
  oneOf(
    choice("unplayed_days", "Last played", [
      { value: "30", label: "Over 30 days ago" },
      { value: "90", label: "Over 90 days ago" },
      { value: "365", label: "Over a year ago" },
    ]),
  ),
];

/** The rows of one versions table, the ones ticked on this page, and the bulk-action runner. */
function useVersions(table: TableParams, scope: ApiQuery, encoding: boolean) {
  const { act } = useOptimizeActions();
  const query = { ...scope, ...table.query, per: PER };
  const versions = useQuery({
    queryKey: keys.optimizedVersions.list(query),
    queryFn: ({ signal }) => api.get<Page<OptimizedVersionTableRow>>(`/optimized_versions${toSearch(query)}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: (state) => (encoding || state.state.data?.rows.some((row) => row.state === "encoding") ? 5_000 : 30_000),
  });
  const rows = useMemo(() => versions.data?.rows ?? [], [versions.data]);
  const { selected: shown, onChange: setSelected } = useRowSelection(useMemo(() => rows.map((row) => row.media_file_id), [rows]));
  const run = (action: OptimizeAction, now = false) =>
    act.mutate({ action, ids: shown, now }, { onSuccess: () => setSelected([]) });
  return { versions, rows, shown, setSelected, run, busy: act.isPending };
}

/**
 * What's scheduled: encoding first, then the queue in the order the
 * transcoder will take it — each numbered in that line, with why it's
 * there, when it's wanted, and whether the budget will have room.
 */
export function QueueTable({ encoding }: { encoding: boolean }) {
  const table = useTableParams({ filters: QUEUE_FILTERS, arrays: QUEUE_ARRAYS, defaultSort: QUEUE_SORT });
  const { versions, rows, shown, setSelected, run, busy } = useVersions(table, { states: QUEUE_STATES }, encoding);
  const columns = useMemo(() => queueColumns(), []);

  return (
    <VersionsLayout
      table={table}
      versions={versions}
      noun="file waiting"
      plural="files waiting"
      emptyTitle="Nothing is waiting"
      emptyDescription="Optimize a file from Needs converting, or let the hourly pass queue the ones no device plays without converting."
      fields={QUEUE_FIELDS}
      actions={
        <>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("prioritize")}>
            Do next
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("optimize", true)}>
            Start now
          </Button>
          <ConfirmButton size="sm" variant="ghost" disabled={busy} onConfirm={() => run("skip")} question="Never make these?">
            Don&apos;t optimize
          </ConfirmButton>
          <ConfirmButton size="sm" variant="ghost" disabled={busy} onConfirm={() => run("delete")} question="Delete? They may be queued again.">
            Delete
          </ConfirmButton>
        </>
      }
      rows={rows}
      shown={shown}
      setSelected={setSelected}
      columns={columns}
      caption="Optimized versions waiting, in the order they'll be made"
    />
  );
}

/**
 * What's been done: versions made, failed, or that an admin said not to
 * make — with how long each took, how much it has played since, and when
 * its file was last played, for deciding what's worth the space.
 */
export function OptimizedTable() {
  const table = useTableParams({ filters: DONE_FILTERS, arrays: DONE_ARRAYS, defaultSort: DONE_SORT });
  const states = table.getAll("states");
  const { versions, rows, shown, setSelected, run, busy } = useVersions(table, states.length > 0 ? {} : { states: DONE_STATES }, false);
  const columns = useMemo(() => doneColumns(), []);

  return (
    <VersionsLayout
      table={table}
      versions={versions}
      noun="version"
      emptyTitle="None yet"
      emptyDescription="Versions show up here once they're made, or if one fails."
      fields={DONE_FIELDS}
      actions={
        <>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("retry")}>
            Retry
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("reencode")}>
            Make again
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run("unskip")}>
            Allow again
          </Button>
          <ConfirmButton size="sm" variant="ghost" disabled={busy} onConfirm={() => run("skip")} question="Delete them and never make them again?">
            Don&apos;t optimize
          </ConfirmButton>
          <ConfirmButton size="sm" variant="ghost" disabled={busy} onConfirm={() => run("delete")} question="Delete? They may be made again.">
            Delete
          </ConfirmButton>
        </>
      }
      rows={rows}
      shown={shown}
      setSelected={setSelected}
      columns={columns}
      caption="Optimized versions made, failed or not wanted"
    />
  );
}

function VersionsLayout({
  table,
  versions,
  noun,
  plural,
  emptyTitle,
  emptyDescription,
  fields,
  actions,
  rows,
  shown,
  setSelected,
  columns,
  caption,
}: {
  table: TableParams;
  versions: ReturnType<typeof useVersions>["versions"];
  noun: string;
  plural?: string;
  emptyTitle: string;
  emptyDescription: string;
  fields: readonly UrlField[];
  actions: ReactNode;
  rows: OptimizedVersionTableRow[];
  shown: string[];
  setSelected: (ids: string[]) => void;
  columns: Column<OptimizedVersionTableRow>[];
  caption: string;
}) {
  const strip = useTableStrip(table, fields);
  return (
    <TableFrame
      toolbar={<TableFilterBar {...strip} count={versions.data?.total} loading={versions.isPending} noun={noun} plural={plural} />}
      bulk={
        <BulkBar count={shown.length} noun="file" onClear={() => setSelected([])}>
          {actions}
        </BulkBar>
      }
      footer={pageFooter({ page: table.page, per: PER, total: versions.data?.total, noun, plural, onPage: table.setPage })}
    >
      {versions.isPending ? (
        <LoadingState label="Loading optimized versions…" />
      ) : versions.isError ? (
        <ErrorState message="Could not load optimized versions." onRetry={() => void versions.refetch()} />
      ) : rows.length === 0 ? (
        table.active > 0 ? (
          <EmptyState title="Nothing matches" description="Try fewer filters." />
        ) : (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        )
      ) : (
        <DataTable
          caption={caption}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.media_file_id}
          sort={table.sort}
          onSortChange={table.setSort}
          selection={{ selected: shown, onChange: setSelected, rowLabel: (row) => `Select ${row.title ?? row.filename ?? "this file"}` }}
          detail={(row) => <OptimizedStatus mediaFileId={row.media_file_id} version={row} admin />}
          card={(row) => <VersionCard row={row} />}
          cardBelow="4xl"
          stickyHeader
        />
      )}
    </TableFrame>
  );
}

function titleCell(row: OptimizedVersionTableRow) {
  return (
    <div className="min-w-0">
      <Link to={`/files/${row.media_file_id}`} className="font-medium text-foreground hover:underline">
        {row.title ?? row.filename ?? "Unknown file"}
      </Link>
      {row.error ? <p className="text-xs text-negative">{row.error}</p> : null}
      {row.interruption && row.state !== "ready" ? (
        <p className="text-xs text-muted">
          Stopped {row.interruptions === 1 ? "once" : `${row.interruptions}×`}: {row.interruption}
        </p>
      ) : null}
    </div>
  );
}

function reasonCell(row: OptimizedVersionTableRow) {
  return row.reason ? OPTIMIZED_REASON_LABELS[row.reason] : row.origin === "manual" ? "Asked for" : "—";
}

function queueColumns(): Column<OptimizedVersionTableRow>[] {
  return [
    {
      key: "queue",
      header: "#",
      sortable: true,
      className: "w-12 tabular-nums text-muted",
      cell: (row) => (row.state === "encoding" ? "▶" : row.queue_position ?? "—"),
    },
    { key: "title", header: "Title", sortable: true, cell: titleCell },
    {
      key: "reason",
      header: "Why",
      cell: (row) => (
        <span>
          {reasonCell(row)}
          {row.prioritized_at ? <span className="text-xs text-primary"> · next</span> : null}
          {row.run_now ? <span className="text-xs text-primary"> · now</span> : null}
        </span>
      ),
    },
    {
      key: "needed_at",
      header: "Wanted",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (row) => (row.needed_at ? <span title={absoluteTime(row.needed_at)}>{untilTime(row.needed_at)}</span> : "—"),
    },
    {
      key: "size",
      header: "Size (about)",
      numeric: true,
      className: "whitespace-nowrap",
      cell: (row) =>
        row.estimated_bytes === null ? (
          "—"
        ) : (
          <span className={row.fits_budget === false ? "inline-flex items-center gap-1 text-warning" : undefined} title={row.fits_budget === false ? "Past what the budget has room for: it waits until there's space" : undefined}>
            {row.fits_budget === false ? <AlertTriangle className="h-3.5 w-3.5" aria-label="Won't fit in the budget" /> : null}
            {formatBytes(row.estimated_bytes)}
          </span>
        ),
    },
    {
      key: "progress",
      header: "Progress",
      sortable: true,
      className: "w-40",
      cell: (row) =>
        row.state === "encoding" ? (
          <div className="space-y-1">
            <ProgressBar value={row.progress} label={`Encoding ${row.title ?? row.filename ?? "file"}`} />
            <p className="text-xs tabular-nums text-muted">{Math.round(row.progress * 100)}%{row.worker ? ` on ${row.worker}` : ""}</p>
          </div>
        ) : (
          <Badge tone={OPTIMIZED_STATE_TONES[row.state]}>{OPTIMIZED_STATE_LABELS[row.state]}</Badge>
        ),
    },
  ];
}

function doneColumns(): Column<OptimizedVersionTableRow>[] {
  return [
    {
      key: "finished_at",
      header: "Finished",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (row) => (row.finished_at ? <span title={absoluteTime(row.finished_at)}>{relativeTime(row.finished_at)}</span> : "—"),
    },
    { key: "title", header: "Title", sortable: true, cell: titleCell },
    { key: "reason", header: "Why", cell: reasonCell },
    { key: "size", header: "Size", sortable: true, numeric: true, className: "whitespace-nowrap", cell: (row) => (row.size ? formatBytes(row.size) : "—") },
    {
      key: "encode_seconds",
      header: "Took",
      sortable: true,
      numeric: true,
      className: "whitespace-nowrap",
      cell: (row) => (row.encode_seconds ? formatDuration(row.encode_seconds) : "—"),
    },
    { key: "plays", header: "Plays since", sortable: true, numeric: true, cell: (row) => (row.state === "ready" ? row.plays_since : "—") },
    {
      key: "last_played_at",
      header: "Last played",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (row) => (row.last_played_at ? <span title={absoluteTime(row.last_played_at)}>{relativeTime(row.last_played_at)}</span> : "never"),
    },
    {
      key: "state",
      header: "State",
      cell: (row) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Badge tone={OPTIMIZED_STATE_TONES[row.state]}>{OPTIMIZED_STATE_LABELS[row.state]}</Badge>
          {row.height ? <span className="text-xs text-muted">{row.height}p</span> : null}
        </span>
      ),
    },
  ];
}

function VersionCard({ row }: { row: OptimizedVersionTableRow }) {
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={OPTIMIZED_STATE_TONES[row.state]}>{OPTIMIZED_STATE_LABELS[row.state]}</Badge>
        {row.queue_position ? <span className="tabular-nums text-muted">#{row.queue_position}</span> : null}
        <Link to={`/files/${row.media_file_id}`} className="font-medium text-foreground hover:underline">
          {row.title ?? row.filename ?? "Unknown file"}
        </Link>
      </div>
      {row.state === "encoding" ? <ProgressBar value={row.progress} label={`Encoding ${row.title ?? "file"}`} /> : null}
      <p className="text-muted">
        {[
          reasonCell(row),
          row.size ? formatBytes(row.size) : row.estimated_bytes ? `about ${formatBytes(row.estimated_bytes)}` : null,
          row.state === "ready" ? `${plural(row.plays_since, "play")} since` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {row.error ? <p className="text-negative">{row.error}</p> : null}
    </div>
  );
}
