import { useState, type ReactNode } from "react";
import { ExternalLink, Eye, EyeOff, Pencil, Plus } from "lucide-react";
import { api } from "@/api/client";
import { CREATOR_FACT_SOURCE_LABELS, CREATOR_PLATFORM_LABELS } from "@/lib/creators";
import { useCreatorChange } from "@/hooks/useCreatorChange";
import { FactForm } from "@/components/creators/FactForm";
import { RemoteAvatar } from "@/components/creators/CreatorAvatar";
import { ActionMenu, ActionMenuItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { CreatorDetail, CreatorFact, CreatorFactKind } from "@/types";

interface Editing {
  kind: CreatorFactKind;
  fact?: CreatorFact;
}

const SECTIONS: { kind: CreatorFactKind; title: string; empty: string }[] = [
  { kind: "detail", title: "About", empty: "Nothing known yet." },
  { kind: "alias", title: "Names they go by", empty: "No other names." },
  { kind: "channel", title: "Their channels", empty: "None known yet." },
  { kind: "link", title: "Find them elsewhere", empty: "No links yet." },
  { kind: "article", title: "Written about them", empty: "Nothing found. Web search is set up in Settings › Integrations." },
];

/**
 * What's known about a creator, each with who said so (PROPOSAL §5.6). Any
 * of it can be corrected, hidden or added to, and no refresh undoes that.
 */
export function CreatorFacts({ creator }: { creator: CreatorDetail }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const hide = useCreatorChange<CreatorFact>(creator.id, (fact) =>
    api.patch<CreatorDetail>(`/creators/${creator.id}/facts/${fact.id}`, { hidden: !fact.hidden }),
  );
  const hiddenCount = SECTIONS.reduce((total, { kind }) => total + creator.facts[kind].filter((fact) => fact.hidden).length, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
        {SECTIONS.map(({ kind, title, empty }) => {
          const facts = creator.facts[kind].filter((fact) => showHidden || !fact.hidden);
          return (
            <section key={kind} aria-label={title} className={cn("min-w-0", kind === "article" && "lg:col-span-2")}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-semibold text-foreground">{title}</h2>
                <Button variant="ghost" size="sm" onClick={() => setEditing({ kind })} aria-label={`Add to ${title}`}>
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Add
                </Button>
              </div>
              {facts.length === 0 ? (
                <p className="text-sm text-muted">{creator.identified_at === null ? "Looking…" : empty}</p>
              ) : (
                <ul className={LAYOUT[kind]}>
                  {facts.map((fact) => (
                    <FactRow key={fact.id} kind={kind} fact={fact} onHide={() => hide.mutate(fact)} onEdit={() => setEditing({ kind, fact })} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {hiddenCount > 0 ? (
        <Button variant="ghost" size="sm" onClick={() => setShowHidden(!showHidden)}>
          {showHidden ? "Leave out what's hidden" : `Show ${hiddenCount} hidden`}
        </Button>
      ) : null}
      {editing ? <FactForm creator={creator} kind={editing.kind} fact={editing.fact} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const LAYOUT: Record<CreatorFactKind, string> = {
  detail: "space-y-1",
  alias: "flex flex-wrap gap-2",
  channel: "space-y-1",
  link: "grid gap-1 sm:grid-cols-2",
  article: "grid gap-1 lg:grid-cols-2",
};

function FactRow({ kind, fact, onHide, onEdit }: { kind: CreatorFactKind; fact: CreatorFact; onHide: () => void; onEdit: () => void }) {
  const menu = (
    <ActionMenu label={`More for ${fact.value}`} className="h-7 w-7 shrink-0 bg-transparent text-muted">
      {(close) => (
        <>
          {/* A channel is which channel it is: the wrong one is hidden, the right one added. */}
          {kind === "channel" ? null : (
            <ActionMenuItem
              icon={<Pencil className="h-4 w-4" aria-hidden />}
              onSelect={() => {
                close();
                onEdit();
              }}
            >
              Correct
            </ActionMenuItem>
          )}
          <ActionMenuItem
            icon={fact.hidden ? <Eye className="h-4 w-4" aria-hidden /> : <EyeOff className="h-4 w-4" aria-hidden />}
            onSelect={() => {
              close();
              onHide();
            }}
          >
            {fact.hidden ? "Show again" : "Not right, hide it"}
          </ActionMenuItem>
        </>
      )}
    </ActionMenu>
  );
  const shape =
    kind === "alias"
      ? "flex items-center gap-1 rounded-full border border-border py-0.5 pl-3 pr-1 text-sm"
      : "flex min-w-0 items-center gap-3 rounded-[var(--radius-control)] px-2 py-1.5 -mx-2 hover:bg-surface-raised";
  return (
    <li className={cn(shape, fact.hidden && "opacity-50")}>
      <FactBody kind={kind} fact={fact} />
      {menu}
    </li>
  );
}

function FactBody({ kind, fact }: { kind: CreatorFactKind; fact: CreatorFact }) {
  switch (kind) {
    case "alias":
      return <span title={fact.shared_name ? "Others go by this too, so a video needs more than this name to match" : undefined}>{fact.value}</span>;
    case "detail":
      return (
        <Lines
          first={
            <>
              <span className="text-muted">{fact.label}</span> {fact.value}
            </>
          }
          second={<SourceOf fact={fact} />}
        />
      );
    case "channel":
      return (
        <>
          <RemoteAvatar url={fact.avatar_url} className="h-10 w-10" />
          <Lines first={<Out fact={fact}>{fact.value}</Out>} second={[fact.handle, <SourceOf key="source" fact={fact} />]} />
        </>
      );
    case "link":
      return <Lines first={<Out fact={fact}>{fact.value}</Out>} second={[fact.platform ? CREATOR_PLATFORM_LABELS[fact.platform] : null, <SourceOf key="source" fact={fact} />]} />;
    case "article":
      return <Lines first={<Out fact={fact}>{fact.value}</Out>} second={[fact.label, fact.snippet]} />;
  }
}

function Lines({ first, second }: { first: ReactNode; second: ReactNode | ReactNode[] }) {
  const parts = (Array.isArray(second) ? second : [second]).filter(Boolean);
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm text-foreground">{first}</p>
      <p className="truncate text-xs text-muted">
        {parts.map((part, index) => (
          <span key={index}>
            {index > 0 ? " · " : null}
            {part}
          </span>
        ))}
      </p>
    </div>
  );
}

function Out({ fact, children }: { fact: CreatorFact; children: ReactNode }) {
  if (!fact.url) return <>{children}</>;
  return (
    <a href={fact.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-primary">
      {children}
      <ExternalLink className="ml-1 inline h-3 w-3 text-muted" aria-label="(opens in a new tab)" />
    </a>
  );
}

function SourceOf({ fact }: { fact: CreatorFact }) {
  const label = fact.edited && fact.source !== "person" ? "Corrected by you" : CREATOR_FACT_SOURCE_LABELS[fact.source];
  return fact.source_url && !fact.edited ? (
    <a href={fact.source_url} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
      {label}
    </a>
  ) : (
    <>{label}</>
  );
}
