import { useQuery } from "@tanstack/react-query";
import { useTestConnection } from "@/hooks/useTestConnection";
import { connectLink, connectionWith } from "@/lib/appConnections";
import { appConnectionsQuery, hookQuery } from "@/lib/queries";
import { keys } from "@/lib/queryKeys";
import { ConnectionCard } from "@/components/settings/ConnectionCard";
import { TestResultLine } from "@/components/settings/TestResultLine";
import { ButtonLink } from "@/components/ui/Button";
import { CardBody } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/PageState";

/**
 * Hook (PROPOSAL §7.9): connected by fog, never pasted here. Once it is, the
 * household asks it for films and shows from search; Test says who Hook
 * takes the person asking to be.
 *
 * The two apps connect in each direction on their own: Stream to Hook, to
 * ask it for things; Hook to Stream, to file what it downloads and start
 * scans. Where fog says its operator could connect one now, the card links
 * to the page in fog that does it and comes back here.
 */
export function HookCard() {
  const status = useQuery(hookQuery());
  const connections = useQuery(appConnectionsQuery());
  const test = useTestConnection("/hook/test", keys.hook.all);
  const connected = status.data?.available === true;
  const asking = connectionWith(connections.data, "hook", "provider");
  const filing = connectionWith(connections.data, "hook", "consumer");
  const askLink = connected ? undefined : connectLink(asking);
  const fileLink = connectLink(filing);
  // Why it can't be connected from here, when fog gave a reason and no link.
  const blocked = !connected && !askLink ? asking?.problem : null;

  return (
    <ConnectionCard
      title="Hook"
      setUp={connected}
      badge="Connected"
      test={connected ? test : null}
      actions={
        askLink ? (
          <ButtonLink href={askLink} target="_self" size="sm">
            Connect
          </ButtonLink>
        ) : null
      }
      description={
        connected
          ? "The household asks Hook for films and shows from search: the telescope beside the search field, or ⇧↵. A request is the asker's in Hook when Hook knows their email."
          : askLink
            ? "Search can ask Hook for films and shows once it's connected. fog sets Hook's address and token and redeploys Stream; nothing is pasted here."
            : "Connect Hook's Library offer on Stream's Integrations tab in fog. fog sets Hook's address and token and redeploys Stream; nothing is pasted here. Then search can ask Hook for films and shows."
      }
    >
      {status.isError ? (
        <CardBody>
          <ErrorState message="Could not load whether Hook is connected." onRetry={() => void status.refetch()} />
        </CardBody>
      ) : test.result ? (
        <CardBody>
          <TestResultLine ok={test.result.ok} message={test.result.message} />
        </CardBody>
      ) : null}
      {blocked ? (
        <CardBody>
          <p className="text-sm text-muted">{blocked}</p>
        </CardBody>
      ) : null}
      {fileLink ? (
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">
            Hook isn't connected to Stream, so it can't file what it downloads into your libraries or start a scan.
          </p>
          <ButtonLink href={fileLink} target="_self" size="sm" variant="secondary" className="shrink-0">
            Connect Hook to Stream
          </ButtonLink>
        </CardBody>
      ) : null}
    </ConnectionCard>
  );
}
