import { useState, type ComponentType, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronRight, Eye, EyeOff, MoreHorizontal, RefreshCw, Search, Settings as SettingsIcon } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/lib/queryKeys";
import { cn } from "@/lib/cn";
import { arrange, move } from "@/lib/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/ActionMenu";
import { toast } from "@/components/ui/Toast";
import type { Library, SidebarLayout } from "@/types";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/fog-ui/ui/sidebar";

export interface SidebarItem {
  /** What the profile's arrangement calls it: `live`, `library:<id>`. */
  key: string;
  to: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  end: boolean;
  library?: Library;
}

const EMPTY: SidebarLayout = { order: [], hidden: [] };

/** Rows are muted until hovered, and the current page wears the primary tint, as Stream's sidebar always has. */
const ROW = "text-muted hover:text-foreground data-[active=true]:bg-primary/10 data-[active=true]:text-primary";

/** True when the sidebar is folded to its icons (never in the phone's sheet). */
function useFolded() {
  const { state, isMobile } = useSidebar();
  return state === "collapsed" && !isMobile;
}

/**
 * Home, then the sidebar's links in the order this profile put them. Each
 * has a "…" (shadcn's SidebarMenuAction: on hover, or always on a touch
 * screen) to move or hide it — and, for an admin, to scan a library.
 * Hidden ones wait in a "More" group that folds open.
 */
export function SidebarNav({
  home,
  items,
  loading = false,
  onNavigate,
}: {
  home: Pick<SidebarItem, "to" | "label" | "icon" | "end">;
  items: SidebarItem[];
  loading?: boolean;
  onNavigate: () => void;
}) {
  const queryClient = useQueryClient();
  const sidebar = useQuery({ queryKey: keys.sidebar.layout(), queryFn: ({ signal }) => api.get<SidebarLayout>("/sidebar", { signal }) });
  const layout = sidebar.data ?? EMPTY;
  const save = useMutation({
    mutationFn: (next: SidebarLayout) => api.put<SidebarLayout>("/sidebar", next),
    // The sidebar answers at once; the server catches up.
    onMutate: (next) => queryClient.setQueryData(keys.sidebar.layout(), next),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.sidebar.all }),
  });
  const [moreOpen, setMoreOpen] = useState(false);
  // Folded to icons there's no room for the More heading; the hidden ones stay hidden.
  const folded = useFolded();

  const arranged = arrange(items, layout.order);
  const shown = arranged.filter((item) => !layout.hidden.includes(item.key));
  const hidden = arranged.filter((item) => layout.hidden.includes(item.key));
  const shownKeys = shown.map(({ key }) => key);

  const actions: ItemActions = {
    move: (key, by) => save.mutate({ order: move(shownKeys, key, by), hidden: layout.hidden }),
    hide: (key) => save.mutate({ order: shownKeys.filter((shownKey) => shownKey !== key), hidden: [...layout.hidden, key] }),
    // Dropped from the order too, so it comes back to its default place.
    show: (key) => save.mutate({ order: shownKeys, hidden: layout.hidden.filter((hiddenKey) => hiddenKey !== key) }),
  };

  // Nothing below Home until the libraries and this profile's order are in:
  // rows that arrive all at once don't move, where the static links drawn
  // first and pushed down by each library were the layout shift on every
  // page load.
  const ready = !loading && !sidebar.isPending;

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarLink item={home} onNavigate={onNavigate} />
          </SidebarMenuItem>
          {ready
            ? shown.map((item, index) => (
                <SidebarRow key={item.key} item={item}>
                  {(close) => (
                    <>
                      <ActionMenuItem icon={<ArrowUp className="h-4 w-4" aria-hidden />} disabled={index === 0} onSelect={() => (actions.move(item.key, -1), close())}>
                        Move up
                      </ActionMenuItem>
                      <ActionMenuItem icon={<ArrowDown className="h-4 w-4" aria-hidden />} disabled={index === shown.length - 1} onSelect={() => (actions.move(item.key, 1), close())}>
                        Move down
                      </ActionMenuItem>
                      <ActionMenuItem icon={<EyeOff className="h-4 w-4" aria-hidden />} onSelect={() => (actions.hide(item.key), close())}>
                        Hide from sidebar
                      </ActionMenuItem>
                      {item.library ? <LibraryActions library={item.library} close={close} /> : null}
                    </>
                  )}
                </SidebarRow>
              ))
            : null}
        </SidebarMenu>
      </SidebarGroup>
      {ready && hidden.length > 0 && !folded ? (
        <SidebarGroup>
          <SidebarGroupLabel asChild className="hover:text-sidebar-foreground">
            <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
              <span className="truncate">More ({hidden.length})</span>
              <ChevronRight className={cn("ml-1 transition-transform", moreOpen && "rotate-90")} aria-hidden />
            </button>
          </SidebarGroupLabel>
          {moreOpen ? (
            <SidebarMenu>
              {hidden.map((item) => (
                <SidebarRow key={item.key} item={item}>
                  {(close) => (
                    <>
                      <ActionMenuItem icon={<Eye className="h-4 w-4" aria-hidden />} onSelect={() => (actions.show(item.key), close())}>
                        Show in sidebar
                      </ActionMenuItem>
                      {item.library ? <LibraryActions library={item.library} close={close} /> : null}
                    </>
                  )}
                </SidebarRow>
              ))}
            </SidebarMenu>
          ) : null}
        </SidebarGroup>
      ) : null}
    </>
  );
}

interface ItemActions {
  move: (key: string, by: -1 | 1) => void;
  hide: (key: string) => void;
  show: (key: string) => void;
}

export function SidebarLink({ item, onNavigate }: { item: Pick<SidebarItem, "to" | "label" | "icon" | "end">; onNavigate?: () => void }) {
  const { to, icon: Icon, end, label } = item;
  const { pathname } = useLocation();
  const active = end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <SidebarMenuButton asChild isActive={active} tooltip={label} className={ROW}>
      <NavLink to={to} end={end} onClick={onNavigate}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        <span>{label}</span>
      </NavLink>
    </SidebarMenuButton>
  );
}

function SidebarRow({ item, children }: { item: SidebarItem; children: (close: () => void) => ReactNode }) {
  const { setOpenMobile } = useSidebar();
  // Following a link closes the phone's sheet; on a wider screen this is a no-op.
  const closeSheet = () => setOpenMobile(false);
  // The rail has no room for a "…"; expanding the sidebar brings it back.
  const collapsed = useFolded();
  return (
    <SidebarMenuItem>
      <SidebarLink item={item} onNavigate={closeSheet} />
      {collapsed ? null : (
        // Shown on hover or focus where there's a pointer; always on a touch screen.
        <ActionMenu label={`More for ${item.label}`} trigger={<SidebarMenuAction showOnHover><MoreHorizontal aria-hidden /></SidebarMenuAction>}>
          {children}
        </ActionMenu>
      )}
    </SidebarMenuItem>
  );
}

/** What an admin can do to a library from the sidebar. */
function LibraryActions({ library, close }: { library: Library; close: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.libraries.all });
  const scan = useMutation({
    mutationFn: () => api.post(`/libraries/${library.id}/scan`),
    onSuccess: () => {
      toast.info(`Scanning ${library.name}…`);
      void refresh();
    },
  });
  const rematch = useMutation({
    mutationFn: () => api.post(`/libraries/${library.id}/rematch`),
    onSuccess: () => toast.info(`Matching ${library.name}'s unmatched titles again…`),
  });
  if (user?.role !== "admin") return null;

  return (
    <>
      <ActionMenuSeparator label="Library" />
      <ActionMenuItem icon={<RefreshCw className="h-4 w-4" aria-hidden />} disabled={library.scanning} onSelect={() => (scan.mutate(), close())}>
        {library.scanning ? "Scanning now…" : "Scan library files"}
      </ActionMenuItem>
      {library.kind === "movies" || library.kind === "shows" ? (
        <ActionMenuItem icon={<Search className="h-4 w-4" aria-hidden />} onSelect={() => (rematch.mutate(), close())}>
          Match unmatched again
        </ActionMenuItem>
      ) : null}
      <ActionMenuItem icon={<SettingsIcon className="h-4 w-4" aria-hidden />} onSelect={() => (close(), navigate("/settings?tab=libraries"))}>
        Edit library
      </ActionMenuItem>
    </>
  );
}
