import { audience, CREATOR_ROLE_LABELS } from "@/lib/creators";
import type { CreatorDetail, CreatorRole } from "@/types";

const SHOWN: CreatorRole[] = ["official", "clips", "full_stream", "guest"];

/** What was found, in numbers, and when it was posted: a row a role, a bar a month. */
export function CreatorGlance({ creator }: { creator: CreatorDetail }) {
  const { glance } = creator;
  const rows = SHOWN.flatMap((role) => {
    const months = glance.timeline[role] ?? [];
    return months.some((count) => count > 0) ? [{ role, months }] : [];
  });
  const figures = [
    { label: "Subscribers", value: glance.subscribers },
    { label: "Channels", value: glance.channels },
    { label: "Videos found", value: glance.videos },
    { label: "Full streams", value: glance.streams },
  ];
  return (
    <section aria-label="At a glance" className="flex flex-col gap-6 rounded-[var(--radius-card)] border border-border bg-surface p-4 lg:flex-row lg:items-center lg:gap-10">
      <dl className="grid shrink-0 grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4 lg:grid-cols-2">
        {figures.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-foreground">{value === null ? "–" : audience(value)}</dd>
          </div>
        ))}
      </dl>
      {rows.length > 0 ? (
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-xs text-muted">What was found from the last year, by month</p>
          {rows.map(({ role, months }) => (
            <Months key={role} role={role} months={months} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** One role's year. Each row is to its own scale: its shape is the point, its number is beside it. */
function Months({ role, months }: { role: CreatorRole; months: number[] }) {
  const most = Math.max(...months);
  const total = months.reduce((sum, count) => sum + count, 0);
  const now = new Date();
  return (
    <div className="flex items-end gap-3" role="img" aria-label={`${CREATOR_ROLE_LABELS[role]}: ${total} videos found from the last year`}>
      <span className="w-20 shrink-0 text-xs text-muted">{CREATOR_ROLE_LABELS[role]}</span>
      <div className="flex h-6 min-w-0 flex-1 items-end gap-0.5">
        {months.map((count, index) => {
          const month = new Date(now.getFullYear(), now.getMonth() - (months.length - 1 - index), 1);
          return (
            <span
              key={index}
              title={`${month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}: ${count}`}
              className="flex h-full min-w-0 flex-1 items-end"
            >
              <span className={count > 0 ? "w-full rounded-t-sm bg-primary" : "w-full bg-border"} style={{ height: count > 0 ? `${Math.max(12, (count / most) * 100)}%` : "1px" }} />
            </span>
          );
        })}
      </div>
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted">{total}</span>
    </div>
  );
}
