import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/api/client";
import { formatBytes } from "@/lib/bytes";
import { CONVERSION_STATUS_LABELS, CONVERSION_STATUS_TONES } from "@/lib/optimized";
import { keys } from "@/lib/queryKeys";
import { toSearch } from "@/lib/tableParams";
import { absoluteTime, relativeTime } from "@/lib/time";
import { useOptimizeActions } from "@/hooks/useOptimizeActions";
import { DataTable, type Column } from "@/fog-ui/fog/data-table";
import { useRowSelection } from "@/fog-ui/fog/table-state";
import { BulkBar } from "@/fog-ui/fog/table-toolbar";
import { TableFilterBar, TableFrame } from "@/fog-ui/fog/table-filter-bar";
import { useTableParams } from "@/hooks/useTableParams";
import { useTableStrip } from "@/hooks/useTableStrip";
import { choice, manyOf, oneOf, type UrlField } from "@/lib/tableConditions";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/PageState";
import { OptimizedStatus } from "./OptimizedStatus";
import { pageFooter } from "./pageFooter";
import { CONVERSION_STATUSES, type TranscodeReportPage, type TranscodeReportRow } from "@/types";

const FILTERS = ["q", "statuses", "device", "library_id", "all_devices"] as const;
const ARRAYS = ["statuses"] as const;
const DEFAULT_SORT = { key: "conversions", direction: "desc" } as const;
const PER = 50;
const STATUS_OPTIONS = CONVERSION_STATUSES.map((status) => ({ value: status, label: CONVERSION_STATUS_LABELS[status] }));
const EVERY_DEVICE = "every";

/**
 * Which devices convert it: one device (`?device=`), or every device
 * (`?all_devices=true`, a file no device plays without converting), as the
 * Devices column says.
 */
function devicesField(devices: readonly string[]): UrlField {
  return {
    field: choice("device", "Converts on", [{ value: EVERY_DEVICE, label: "Every device" }, ...devices.map((device) => ({ value: device, label: device }))]),
    read: (params) => [...(params.get("all_devices") === "true" ? [EVERY_DEVICE] : []), ...(params.get("device") ? [params.get("device")!] : [])],
    write: (values) => ({
      all_devices: values.includes(EVERY_DEVICE) ? "true" : null,
      device: values.filter((value) => value !== EVERY_DEVICE).at(-1) ?? null,
    }),
  };
}

function conversionFields(facets: TranscodeReportPage["facets"] | undefined): UrlField[] {
  return [
    manyOf(choice("statuses", "Optimized", STATUS_OPTIONS)),
    devicesField(facets?.devices ?? []),
    oneOf(choice("library_id", "Library", facets?.libraries.map((library) => ({ value: library.id, label: library.name })) ?? [])),
  ];
}

/**
 * What still needs doing: the files some device seen this month would have
 * to convert, the ones converted most for someone first, with where each
 * stands on being optimized and the levers to change it — one file or many.
 */
export function ConvertingTable() {
  const table = useTableParams({ filters: FILTERS, arrays: ARRAYS, defaultSort: DEFAULT_SORT });
  const { act } = useOptimizeActions();
  const query = { ...table.query, per: PER };
  const report = useQuery({
    queryKey: keys.playbackDecisions.report(query),
    queryFn: ({ signal }) => api.get<TranscodeReportPage>(`/playback_decisions/transcode_report${toSearch(query)}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: (state) => (state.state.data?.rows.some((row) => row.status === "encoding") ? 10_000 : false),
  });
  const rows = useMemo(() => report.data?.rows ?? [], [report.data]);
  const { selected: shown, onChange: setSelected } = useRowSelection(useMemo(() => rows.map((row) => row.media_file_id), [rows]));
  const columns = useMemo(() => conversionColumns(), []);
  const run = (action: "optimize" | "skip", now = false) => act.mutate({ action, ids: shown, now }, { onSuccess: () => setSelected([]) });

  const strip = useTableStrip(table, useMemo(() => conversionFields(report.data?.facets), [report.data?.facets]));

  return (
    <TableFrame
      toolbar={<TableFilterBar {...strip} count={report.data?.total} loading={report.isPending} noun="file" />}
      bulk={
        <BulkBar count={shown.length} noun="file" onClear={() => setSelected([])}>
          <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => run("optimize")}>
            Optimize tonight
          </Button>
          <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => run("optimize", true)}>
            Optimize now
          </Button>
          <ConfirmButton size="sm" variant="ghost" disabled={act.isPending} onConfirm={() => run("skip")} question="Never optimize these?">
            Don&apos;t optimize
          </ConfirmButton>
        </BulkBar>
      }
      footer={pageFooter({ page: table.page, per: PER, total: report.data?.total, noun: "file", onPage: table.setPage })}
    >
      {report.isPending ? (
        <LoadingState label="Working out what needs converting…" />
      ) : report.isError ? (
        <ErrorState message="Could not build the report." onRetry={() => void report.refetch()} />
      ) : rows.length === 0 ? (
        table.active > 0 ? (
          <EmptyState title="No files match" description="Try fewer filters." />
        ) : (
          <EmptyState title="Nothing needs converting" description="Every device seen this month plays every file without converting its video." />
        )
      ) : (
        <DataTable
          caption="Files a recent device would convert"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.media_file_id}
          sort={table.sort}
          onSortChange={table.setSort}
          selection={{ selected: shown, onChange: setSelected, rowLabel: (row) => `Select ${row.title ?? row.filename}` }}
          detail={(row) => <ConversionDetail row={row} />}
          card={(row) => <ConversionCard row={row} />}
          cardBelow="4xl"
          stickyHeader
        />
      )}
    </TableFrame>
  );
}

function conversionColumns(): Column<TranscodeReportRow>[] {
  return [
    {
      key: "title",
      header: "Title",
      sortable: true,
      cell: (row) => (
        <div className="min-w-0">
          <Link to={`/files/${row.media_file_id}`} className="font-medium text-foreground hover:underline">
            {row.title ?? row.filename}
          </Link>
          <p className="text-xs text-muted">{row.library?.name}</p>
        </div>
      ),
    },
    {
      key: "devices",
      header: "Devices",
      sortable: true,
      cell: (row) => (
        <span title={row.devices.map((device) => device.device).join(", ")}>
          {row.all_devices ? "Every device" : row.devices.map((device) => device.device).join(", ")}
        </span>
      ),
    },
    {
      key: "conversions",
      header: "Converted (30 days)",
      sortable: true,
      numeric: true,
      cell: (row) => row.conversions || "—",
    },
    {
      key: "last_converted_at",
      header: "Last converted",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (row) => (row.last_converted_at ? <span title={absoluteTime(row.last_converted_at)}>{relativeTime(row.last_converted_at)}</span> : "—"),
    },
    { key: "size", header: "Size", sortable: true, numeric: true, className: "whitespace-nowrap", cell: (row) => formatBytes(row.size) },
    {
      key: "status",
      header: "Optimized",
      sortable: true,
      cell: (row) => <Badge tone={CONVERSION_STATUS_TONES[row.status]}>{CONVERSION_STATUS_LABELS[row.status]}</Badge>,
    },
  ];
}

function ConversionCard({ row }: { row: TranscodeReportRow }) {
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={CONVERSION_STATUS_TONES[row.status]}>{CONVERSION_STATUS_LABELS[row.status]}</Badge>
        <Link to={`/files/${row.media_file_id}`} className="font-medium text-foreground hover:underline">
          {row.title ?? row.filename}
        </Link>
      </div>
      <p className="text-muted">
        {[
          row.conversions ? `converted ${row.conversions}× this month` : "not converted this month",
          row.all_devices ? "every device" : row.devices.map((device) => device.device).join(", "),
          formatBytes(row.size),
        ].join(" · ")}
      </p>
    </div>
  );
}

function ConversionDetail({ row }: { row: TranscodeReportRow }) {
  return (
    <div className="grid gap-6 text-sm lg:grid-cols-2">
      <div className="space-y-1">
        <p className="font-medium text-foreground">Why each device converts it</p>
        {row.devices.map((device) => (
          <p key={device.device} className="text-muted">
            <span className="text-foreground">{device.device}:</span> {device.summary}
          </p>
        ))}
      </div>
      <div className="space-y-1">
        <p className="font-medium text-foreground">Optimized version</p>
        <OptimizedStatus mediaFileId={row.media_file_id} version={row.optimized} admin />
      </div>
    </div>
  );
}
