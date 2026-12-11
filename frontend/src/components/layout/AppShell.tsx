import { Suspense, useEffect, useState, type CSSProperties } from "react";
import { HintProvider } from "@/fog-ui/fog/hint";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BookOpen, Moon, Search, Sun, Tv, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { LIBRARY_KIND_ICONS } from "@/lib/libraries";
import { keys } from "@/lib/queryKeys";
import { HOME_NAV, navFor } from "@/lib/nav";
import { manual } from "@/lib/manual";
import { librariesQuery } from "@/lib/queries";
import { useAuth } from "@/hooks/useAuth";
import { useCatalogVersion } from "@/hooks/useCatalogVersion";
import { useTheme } from "@/hooks/useTheme";
import { useVisibleNav } from "@/hooks/useVisibleNav";
import { RouteErrorBoundary } from "@/components/layout/RouteErrorBoundary";
import { LoadingState } from "@/components/ui/PageState";
import { CommandPalette } from "@/components/layout/CommandPaletteLauncher";
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar";
import { useProfile } from "@/hooks/useProfile";
import { TV_KEY } from "@/lib/tv";
import { settingsPath, settingsSectionsFor, type SettingsSection } from "@/lib/settings";
import { cn } from "@/lib/cn";
import type { NotificationsResponse, SettingsAttention, SetupStatus } from "@/types";
import { BrandMark } from "@/components/layout/BrandMark";
import { SidebarNav, type SidebarItem } from "@/components/layout/SidebarNav";
import { SidebarBrand, SidebarDock, SidebarEdge, SidebarMobileBar } from "@/fog-ui/fog/sidebar";
import { DropdownMenuItem } from "@/fog-ui/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/fog-ui/ui/sidebar";

/** How often the bell re-asks for the unread count, and the cog what wants a look. */
const UNREAD_POLL_MS = 120_000;

/** Rows are muted until hovered, and the current page wears the primary tint. */
const ROW = "text-muted hover:text-foreground data-[active=true]:bg-primary/10 data-[active=true]:text-primary";

/** fog-ui's sidebar remembers whether it was folded to icons in this cookie. */
const startsOpen = () => !document.cookie.split("; ").includes("sidebar_state=false");

/**
 * The app frame: fog-ui's sidebar, laid out to fog's standard (fog-ui
 * SIDEBAR.md), beside the page. Stream's mark and name at the top; search
 * (⌘K), Home, the libraries and the rest in this profile's order; and a
 * dock of the profile's menu (switch profile, sign in a TV, theme, sign
 * out), the notifications bell and the settings cog. It folds to icons
 * (⌘B, remembered in fog-ui's cookie), and on a phone it is a sheet opened
 * from the bar across the top of the page.
 */
export function AppShell() {
  // Back on the desktop layout: the player's Back comes here again.
  useEffect(() => {
    try {
      sessionStorage.removeItem(TV_KEY);
    } catch {
      // A nicety.
    }
  }, []);
  const { pathname } = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);

  const sectionLabel = navFor(pathname)?.label;
  useEffect(() => {
    document.title = sectionLabel ? `Stream › ${sectionLabel}` : "Stream";
  }, [sectionLabel]);

  // What Hook or Sonarr just delivered shows up without a reload.
  useCatalogVersion();

  return (
    <SidebarProvider defaultOpen={startsOpen()} style={{ "--sidebar-width": "15rem" } as CSSProperties}>
      <StreamSidebar onSearch={() => setPaletteOpen(true)} />
      {/* The sidebar sets its own tooltip provider with no delay; the pages keep fog's. */}
      <HintProvider>
        <SidebarInset className="min-w-0">
          <SidebarMobileBar mark={<BrandMark className="h-6 w-6" />} name="Stream" link={<Link to="/" />} />
          <main className="min-w-0 flex-1">
            <RouteErrorBoundary>
              <Suspense fallback={<LoadingState />}>
                <Outlet />
              </Suspense>
            </RouteErrorBoundary>
          </main>
        </SidebarInset>
      </HintProvider>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </SidebarProvider>
  );
}

function StreamSidebar({ onSearch }: { onSearch: () => void }) {
  const { user, signOut } = useAuth();
  const { profile, switchProfile } = useProfile();
  const kid = profile?.kind === "kid";
  const { theme, toggle } = useTheme();
  const { pathname, search } = useLocation();
  const { setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  // Following a link closes the phone's sheet; on a wider screen this is a no-op.
  const closeSheet = () => setOpenMobile(false);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  // The bell needs the count, not the rows — per=1 keeps the answer small.
  const { data: unreadCount } = useQuery({
    queryKey: keys.notifications.unreadCount(),
    queryFn: ({ signal }) => api.get<NotificationsResponse>("/notifications?per=1", { signal }),
    select: (response) => response.unread_count,
    refetchInterval: UNREAD_POLL_MS,
  });

  // Where fog is, for help: Stream's manual from fog, beside the page, with
  // the reference fog writes. Off fog, help reads the bundled manual.
  const { data: fog } = useQuery({
    queryKey: keys.session.setup(),
    queryFn: ({ signal }) => api.get<SetupStatus>("/setup", { signal }),
    select: (status) => status.fog ?? null,
    staleTime: Infinity,
  });

  // What in Settings wants a look: the cog's dot, and a dot on its section.
  // A kid profile has no Settings to ask about.
  const { data: attention } = useQuery({
    queryKey: keys.settingsAttention.all,
    queryFn: ({ signal }) => api.get<SettingsAttention>("/settings/attention", { signal }),
    select: (response) => response.items,
    refetchInterval: UNREAD_POLL_MS,
    enabled: !kid,
  });
  const attentionLabel =
    attention && attention.length > 0 ? (attention.length === 1 ? attention[0]?.reason : `${attention.length} things want a look`) : undefined;
  const onSettings = pathname.startsWith("/settings");
  const currentSection = onSettings ? (new URLSearchParams(search).get("tab") ?? "general") : null;

  // Each library is a destination of its own, the way Plex lists them.
  const { data: libraries, isPending: librariesPending } = useQuery(librariesQuery());
  const nav = useVisibleNav();
  const navItems: SidebarItem[] = [
    ...(libraries ?? []).map((library) => ({
      key: `library:${library.id}`,
      to: `/library/${library.id}`,
      label: library.name,
      icon: LIBRARY_KIND_ICONS[library.kind],
      end: false,
      library,
    })),
    // The bell and the cog are in the dock.
    ...nav.entries.filter((entry) => entry.sidebar !== false),
  ];
  const ThemeIcon = theme === "dark" ? Sun : Moon;

  return (
    <Sidebar collapsible="icon">
      <SidebarBrand mark={<BrandMark className="h-6 w-6" />} name="Stream" link={<Link to="/" onClick={closeSheet} />} />
      <SidebarContent className="gap-0">
        <nav aria-label="Navigation" className="contents">
          <SidebarGroup className="pb-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={`Search (${mac ? "⌘K" : "Ctrl K"})`}
                  className={ROW}
                  onClick={() => {
                    closeSheet();
                    onSearch();
                  }}
                >
                  <Search aria-hidden />
                  <span>Search</span>
                  <kbd className="ml-auto text-xs">{mac ? "⌘K" : "Ctrl K"}</kbd>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarNav home={HOME_NAV} items={navItems} loading={librariesPending || nav.pending} onNavigate={closeSheet} />
        </nav>
      </SidebarContent>
      <SidebarDock
        user={{
          // The dock is whoever is watching: the profile, on the account's sign-in.
          name: profile?.name ?? user?.name ?? "",
          detail: profile ? user?.name : user?.role,
          avatar: profile ? <ProfileAvatar profile={profile} size="sm" /> : undefined,
          // With no profile chosen it is the account's own: fog's picture.
          image: user?.avatar_url ?? undefined,
        }}
        menu={
          <>
            {profile ? (
              <DropdownMenuItem onSelect={switchProfile}>
                <Users aria-hidden />
                Switch profile
              </DropdownMenuItem>
            ) : null}
            {kid ? null : (
              <DropdownMenuItem asChild>
                <Link to="/pair" onClick={closeSheet}>
                  <Tv aria-hidden />
                  Sign in a TV
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <Link to="/help" onClick={closeSheet}>
                <BookOpen aria-hidden />
                Help
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={toggle}>
              <ThemeIcon aria-hidden />
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </DropdownMenuItem>
          </>
        }
        onSignOut={signOut}
        notifications={{
          link: <Link to="/notifications" onClick={closeSheet} />,
          unread: unreadCount ?? 0,
          active: pathname.startsWith("/notifications"),
        }}
        // A kid profile gets the watching, not the running (PROPOSAL §7.4).
        // On fog, the sheet reads from fog; anywhere else, Stream's own manual.
        // The sheet links to the whole manual, at Help (/help).
        help={{ app: fog?.app ?? "stream", fogUrl: fog?.url, name: "Stream", manual, onNavigate: (to) => navigate(to), page: "/help" }}
        settings={
          kid
            ? undefined
            : {
                link: <Link to="/settings" onClick={closeSheet} />,
                active: onSettings,
                attention: attentionLabel,
                menu: settingsSectionsFor(user?.role).map((section) => (
                  <SettingsSectionItem
                    key={section.key}
                    section={section.key}
                    label={section.label}
                    current={currentSection === section.key}
                    attention={attention?.filter((item) => item.section === section.key).map((item) => item.reason)}
                    onNavigate={closeSheet}
                  />
                )),
              }
        }
      />
      <SidebarEdge />
    </Sidebar>
  );
}

/** One of Settings' sections in the cog's menu, with a dot when something in it wants a look. */
function SettingsSectionItem({
  section,
  label,
  current,
  attention = [],
  onNavigate,
}: {
  section: SettingsSection;
  label: string;
  current: boolean;
  attention?: string[];
  onNavigate: () => void;
}) {
  return (
    <DropdownMenuItem asChild>
      <Link
        to={settingsPath(section)}
        onClick={onNavigate}
        aria-current={current ? "page" : undefined}
        title={attention.length > 0 ? attention.join("\n") : undefined}
        className={cn(current && "font-medium text-primary")}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {attention.length > 0 ? (
          <span className="size-2 shrink-0 rounded-full bg-primary" role="img" aria-label={attention.join("; ")} />
        ) : null}
      </Link>
    </DropdownMenuItem>
  );
}
