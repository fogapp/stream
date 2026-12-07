import type { UserRole } from "@/types";

/**
 * Settings' sections, in order: the page's tabs and the sidebar cog's menu
 * both read this. `admin` sections aren't offered to anyone who'd only get
 * a 403.
 */
export const SETTINGS_SECTIONS = [
  { key: "general", label: "General", admin: false },
  { key: "viewing", label: "Viewing", admin: false },
  { key: "profiles", label: "Profiles", admin: true },
  { key: "libraries", label: "Libraries", admin: false },
  { key: "integrations", label: "Integrations", admin: false },
  { key: "plex", label: "Import from Plex", admin: true },
  { key: "youtube", label: "YouTube", admin: true },
  { key: "transcoders", label: "Transcoders", admin: true },
  { key: "users", label: "Users", admin: false },
  { key: "tokens", label: "API tokens", admin: false },
  { key: "jobs", label: "Background jobs", admin: true },
  { key: "about", label: "About", admin: false },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];

export function isSettingsSection(value: string | null): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section.key === value);
}

/** The sections this user is offered. */
export function settingsSectionsFor(role: UserRole | undefined) {
  return SETTINGS_SECTIONS.filter((section) => role === "admin" || !section.admin);
}

/** Where a section lives: General is the bare page. */
export function settingsPath(section: SettingsSection): string {
  return section === "general" ? "/settings" : `/settings?tab=${section}`;
}
