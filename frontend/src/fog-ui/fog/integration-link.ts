// One app on the other end of a want with this one, as fog names it
// (GET /app/v1/integrations), and the link into fog that connects the two.
// No React: an app that draws its own button uses this alone.

/** One entry of fog's answer, as it arrives. */
export interface Integration {
  app: string
  /** The other app's part: "provider" when this app wants it, "consumer" when it wants this app. */
  role: "provider" | "consumer"
  installed: boolean
  state: "available" | "pending" | "connected"
  incomplete?: boolean
  consent?: boolean
  /** Connecting stops the consumer for a moment. */
  restarts?: boolean
  problem?: string
  /** Where an operator connects the two. Absent when nobody looking could. */
  connectUrl?: string
}

/**
 * The link into fog for one integration, with the page to come back to
 * (this one, unless told another). Undefined when it can't be connected by
 * whoever is looking.
 */
export function connectHref(integration: Integration, returnTo?: string): string | undefined {
  if (!integration.connectUrl) return undefined
  const back = returnTo ?? (typeof window === "undefined" ? "" : window.location.href)
  if (!back) return integration.connectUrl
  const sep = integration.connectUrl.includes("?") ? "&" : "?"
  return `${integration.connectUrl}${sep}return_to=${encodeURIComponent(back)}`
}
