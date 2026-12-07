import type { ReactNode } from "react";
import { EmptyState, LoadingState } from "@/components/ui/PageState";
import { Button } from "@/components/ui/Button";

/** What TvQueryState reads of a query, plain or infinite. */
interface TvQuery<T> {
  isPending: boolean;
  isError: boolean;
  data: T | undefined;
  refetch: () => unknown;
}

/**
 * The loading / error / empty / data split of a TV list screen
 * (frontend/CLAUDE.md: a failed query never renders as an empty list).
 * The error has a Retry the remote can reach — there's no reload key on
 * a remote — and TvShell focuses it. A page after the first that failed
 * leaves what's shown in place (LoadMore says so), as does a background
 * refetch that failed.
 */
export function TvQueryState<T>({
  query,
  errorMessage,
  empty,
  isEmpty,
  children,
}: {
  query: TvQuery<T>;
  errorMessage: string;
  empty?: { title: string; description?: string };
  isEmpty?: (data: T) => boolean;
  children: (data: T) => ReactNode;
}) {
  if (query.isError && query.data === undefined) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-xl text-negative">{errorMessage}</p>
        <Button data-tv variant="secondary" className="h-12 px-6 text-xl" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (query.isPending || query.data === undefined) return <LoadingState />;
  const data = query.data;
  if (empty && (isEmpty ? isEmpty(data) : Array.isArray(data) && data.length === 0)) return <EmptyState title={empty.title} description={empty.description} />;
  return <>{children(data)}</>;
}

