import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api/client";
import { FogManualPage } from "@/fog-ui/fog/manual-page";
import { PageHeader } from "@/components/layout/PageHeader";
import { manual } from "@/lib/manual";
import { keys } from "@/lib/queryKeys";
import type { SetupStatus } from "@/types";

/**
 * Stream's manual, whole: every page, grouped, searchable, each with what's
 * on it. The dock's help sheet is a glance at the screen in view; this is
 * where to look something up. It reads the manual bundled with this build,
 * so it is always this version's; on fog it links fog's reference too.
 */
export function Help() {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const navigate = useCallback(
    (to: string, opts?: { replace?: boolean }) => routerNavigate(to, opts),
    [routerNavigate],
  );
  const { data: fog } = useQuery({
    queryKey: keys.session.setup(),
    queryFn: ({ signal }) => api.get<SetupStatus>("/setup", { signal }),
    select: (status) => status.fog ?? null,
    staleTime: Infinity,
  });
  return (
    <>
      <PageHeader title="Help" />
      <FogManualPage
        manual={manual}
        name="Stream"
        app={fog?.app ?? "stream"}
        base="/help"
        location={location}
        navigate={navigate}
        fogUrl={fog?.url}
      />
    </>
  );
}
