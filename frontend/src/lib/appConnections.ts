import { connectHref } from "@/fog-ui/fog/integration-link";
import type { AppConnection } from "@/types";

/** Stream's connection with one app, from one end: "provider" is Stream wanting it, "consumer" it wanting Stream. */
export function connectionWith(list: AppConnection[] | undefined, app: string, role: AppConnection["role"]) {
  return list?.find((c) => c.app === app && c.role === role);
}

/** The link into fog that connects the two and comes back to this page; nothing when this admin can't. */
export function connectLink(connection: AppConnection | undefined): string | undefined {
  if (!connection?.connect_url) return undefined;
  return connectHref({ ...connection, problem: connection.problem ?? undefined, connectUrl: connection.connect_url });
}
