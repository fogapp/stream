// The rest of the viewing pages load when opened too, but are fetched once the
// browser is idle (warmPages, from main.tsx), so moving around still feels
// instant. Home, a film's and a show's page, the player and Downloads stay in
// the first load: they're where a visit starts, or what plays offline.
export const viewingPages = {
  Library: () => import("@/pages/Library"),
  Notifications: () => import("@/pages/Notifications"),
  PersonDetail: () => import("@/pages/PersonDetail"),
  Collections: () => import("@/pages/Collections"),
  CollectionDetail: () => import("@/pages/CollectionDetail"),
  Playlists: () => import("@/pages/Playlists"),
  PlaylistDetail: () => import("@/pages/PlaylistDetail"),
  ChannelDetail: () => import("@/pages/ChannelDetail"),
  VideoDetail: () => import("@/pages/VideoDetail"),
  Subscriptions: () => import("@/pages/Subscriptions"),
  Creators: () => import("@/pages/Creators"),
  CreatorDetail: () => import("@/pages/CreatorDetail"),
  ClipDetail: () => import("@/pages/ClipDetail"),
};

/** Fetch the viewing pages ahead of being opened; called once the app is idle. */
export function warmPages() {
  for (const load of Object.values(viewingPages)) void load().catch(() => undefined);
}
