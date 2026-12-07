import { useEffect, useRef, type ReactNode } from "react";
import { Tabs as TabsRoot, TabsContent, TabsList, TabsTrigger } from "@/fog-ui/ui/tabs";
import { cn } from "@/lib/cn";

export interface TabDescriptor<K extends string> {
  key: K;
  label: string;
}

/**
 * Tabs across the top of a page section: the strip (TabList) and the active
 * tab's panel (TabPanel), inside one Tabs. fog-ui's tabs (Radix) give the
 * strip its semantics — one stop in the Tab order, arrows move between tabs
 * and switch as they go, each panel labelled by its tab. The page still
 * decides what each tab shows and where the value lives (state, ?tab=).
 */
export function Tabs<K extends string>({
  active,
  onChange,
  children,
  className,
}: {
  active: K;
  onChange: (key: K) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <TabsRoot value={active} onValueChange={(key) => onChange(key as K)} className={cn("block", className)}>
      {children}
    </TabsRoot>
  );
}

// Both looks draw focus inside the tab: the strip scrolls sideways, which
// would clip an outline drawn outside it.
const FOCUS = "focus-visible:ring-0 focus-visible:outline-2 focus-visible:-outline-offset-2";

const LOOKS = {
  // A page's sections: an underline, the active one on the primary line.
  line: {
    list: "-mb-px flex w-full justify-start gap-1 rounded-none p-0",
    tab: "h-10 flex-none rounded-none border-0 border-b-2 border-transparent px-3 text-sm font-normal text-muted shadow-none transition-colors hover:border-border hover:text-foreground lg:h-9 after:hidden data-[state=active]:border-primary! data-[state=active]:font-medium data-[state=active]:text-foreground",
  },
  // A small strip inside a dialog: Segmented's joined buttons, the active one filled.
  segmented: {
    list: "inline-flex max-w-full gap-0 rounded-[var(--radius-control)] border border-border bg-transparent p-0",
    tab: "h-6 flex-none rounded-none border-0 bg-surface px-2 py-0 text-xs font-normal text-muted shadow-none transition-colors not-first:border-l not-first:border-border hover:bg-surface-raised hover:text-foreground data-[state=active]:bg-primary! data-[state=active]:text-primary-foreground! data-[state=active]:shadow-none! data-[state=active]:border-border!",
  },
} as const;

/**
 * The strip. It scrolls sideways rather than wrapping: a dozen settings tabs
 * on a phone are a swipe, not a stack, and the active one is scrolled into
 * view so a deep link never lands on a tab that is off the edge.
 */
export function TabList<K extends string>({
  tabs,
  label,
  active,
  look = "line",
}: {
  tabs: readonly TabDescriptor<K>[];
  label: string;
  active: K;
  look?: keyof typeof LOOKS;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list || list.scrollWidth <= list.clientWidth) return;
    list.querySelector<HTMLButtonElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active]);
  // The list sizes to its tabs: upstream's fixed height (h-9, behind a group
  // selector a plain h-auto doesn't outrank) would clip the active underline
  // wherever a tab is h-10.
  return (
    <TabsList
      ref={listRef}
      variant={look === "line" ? "line" : "default"}
      aria-label={label}
      className={cn("scrollbar-none h-auto overflow-x-auto group-data-[orientation=horizontal]/tabs:h-auto", LOOKS[look].list)}
    >
      {tabs.map((tab) => (
        <TabsTrigger key={tab.key} value={tab.key} className={cn("shrink-0 whitespace-nowrap", FOCUS, LOOKS[look].tab)}>
          {tab.label}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

/** The active tab's panel; labelled by its tab. */
export function TabPanel({ value, children, className }: { value: string; children: ReactNode; className?: string }) {
  return (
    <TabsContent value={value} className={className}>
      {children}
    </TabsContent>
  );
}
