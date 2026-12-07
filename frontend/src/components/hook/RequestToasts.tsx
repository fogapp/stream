import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError, apiErrorMessage } from "@/api/client";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { ToastCard } from "@/components/ui/Toast";
import { useTrackedRequests } from "@/hooks/useHookRequests";
import { arrivedLink, requestLine } from "@/lib/hook";
import { dismissRequest, pollEvery, progressPath, type TrackedRequest } from "@/lib/hookRequests";
import { keys } from "@/lib/queryKeys";
import type { HookProgress } from "@/types";

/** The players fill the window: nothing waits over a film. */
const PLAYING = /^\/(watch|stream|tv)(\/|$)|^\/live\/\d+$|^\/downloads\/./;

/**
 * What was asked of Hook, on its way (PROPOSAL §7.9): a toast per request
 * that stays until it is dismissed — how far the download is and roughly
 * how long is left, then a link to it in Stream once it plays. Each is a
 * card of its own on the toaster's stack, redrawn as its progress moves,
 * and taken off it when the request is dismissed or a player opens.
 */
export function RequestToasts() {
  const requests = useTrackedRequests();
  const { pathname } = useLocation();
  if (PLAYING.test(pathname)) return null;

  return (
    <>
      {requests.map((request) => (
        <RequestToast key={request.key} request={request} />
      ))}
    </>
  );
}

function RequestToast({ request }: { request: TrackedRequest }) {
  const { data, error } = useQuery({
    queryKey: keys.hook.progress(request.key, request.seasons),
    queryFn: ({ signal }) => api.get<HookProgress>(progressPath(request), { signal }),
    refetchInterval: (query) => pollEvery(query.state.data?.phase),
  });
  // A kid's profile doesn't ask Hook, or hear how the grown-ups' asks are going.
  const forbidden = error instanceof ApiError && error.status === 403;
  const id = `request-${request.key}`;

  useEffect(() => {
    if (forbidden) return void toast.dismiss(id);
    // No ✕ or swipe of sonner's own: Dismiss is the card's, and it forgets the request.
    toast.custom(() => <RequestCard request={request} data={data} error={error} />, { id, duration: Infinity, dismissible: false });
  }, [id, forbidden, request, data, error]);

  useEffect(() => () => void toast.dismiss(id), [id]);

  return null;
}

function RequestCard({ request, data, error }: { request: TrackedRequest; data: HookProgress | undefined; error: Error | null }) {
  const dismiss = () => dismissRequest(request.key);
  const title = data?.title || request.title;
  const available = data?.phase === "available";
  const link = data ? arrivedLink(request.kind, data) : null;
  const line = data ? requestLine(data) : error ? apiErrorMessage(error, "Hook isn't answering.") : "Asking Hook…";
  const measured = data !== undefined && data.phase !== "unreleased" && data.phase !== "stalled";
  // Hook couldn't settle it on its own (a download it couldn't verify): the person does, in Hook.
  const review = data?.phase === "stalled" ? data.hook_url : null;

  return (
    <ToastCard role="group" aria-label={`Requested: ${title}`} onDismiss={dismiss}>
      <p className="truncate font-medium text-foreground">{title}</p>
      <p className="break-words text-muted">{line}</p>
      {measured ? <ProgressBar className="mt-2 bg-foreground/15" value={data.progress ?? 0} label={`${title}: how much has arrived`} /> : null}
      {link || review ? (
        <div className="mt-2 flex flex-wrap gap-x-4">
          {link ? (
            // Arrived: opening it is the toast's last job. A show part-way stays to count the rest.
            <Link to={link.to} state={link.state} onClick={available ? dismiss : undefined} className="font-medium text-primary hover:text-primary-hover">
              {available ? "Watch in Stream" : "Open in Stream"}
            </Link>
          ) : null}
          {review ? (
            <a href={review} target="_blank" rel="noreferrer" className="font-medium text-primary hover:text-primary-hover">
              Look in Hook
            </a>
          ) : null}
        </div>
      ) : null}
    </ToastCard>
  );
}
