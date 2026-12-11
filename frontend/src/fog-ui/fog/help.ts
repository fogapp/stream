// In-app help (fog's docs/docs-contract.md): an app's manual, from fog, read
// beside the app. Where fog is, the address of the page for the screen in
// view, and the ? key. A file of its own: a hook beside components would
// break React's fast refresh.
import { useEffect } from "react"

/**
 * fog's address. An app knows it as its sign-in issuer (OIDC_ISSUER) and
 * should pass it; failing that, fog is fog.<the household's domain>, which
 * is where an app on its default host (stream.<domain>) finds it.
 */
function fogOrigin(fogUrl?: string, host: string = window.location.host): string {
  if (fogUrl) {
    try {
      return new URL(fogUrl).origin
    } catch {
      // Not an address: fall through to the household's domain.
    }
  }
  const [, ...domain] = host.split(".")
  return `${window.location.protocol}//fog.${domain.join(".")}`
}

/** What the page wears: the app's own scheme, when it says. */
function currentScheme(): "dark" | "light" | undefined {
  const s = document.documentElement.dataset.scheme
  return s === "dark" || s === "light" ? s : undefined
}

/**
 * The help page for app's screen at route (a path with its query, the
 * screen in view by default): fog picks the page of the manual whose routes
 * name it, or the overview.
 */
function helpUrl(app: string, opts: { fogUrl?: string; route?: string; scheme?: "dark" | "light" } = {}): string {
  const { pathname, search } = window.location
  const q = new URLSearchParams({ route: opts.route ?? pathname + search })
  const scheme = opts.scheme ?? currentScheme()
  if (scheme) q.set("theme", scheme)
  return `${fogOrigin(opts.fogUrl)}/docs-help/${encodeURIComponent(app)}?${q}`
}

/** ? opens help, anywhere but in a field someone is typing in. */
function useHelpHotkey(open: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      e.preventDefault()
      open()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, enabled])
}

/** Help asked for on the app's help page (?, or the dock's button): the page's search takes it. */
const HELP_SEARCH_EVENT = "fog:help-search"

export { currentScheme, fogOrigin, HELP_SEARCH_EVENT, helpUrl, useHelpHotkey }
