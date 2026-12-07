import { lazy, Suspense, useState, type ComponentProps } from "react";
import { ImagePlus } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/Button";
import type { VideoDetail, VideoIdentity } from "@/types";

// The admin's editors load when they're opened: most visits (and every kid
// profile) never open one, so none of them is in the page that holds it.

const MetadataEditorForm = lazy(() =>
  import("@/components/viewing/MetadataEditor").then((module) => ({ default: module.MetadataEditor })),
);
const ArtworkPickerForm = lazy(() =>
  import("@/components/viewing/ArtworkPicker").then((module) => ({ default: module.ArtworkPickerDialog })),
);
const IdentifyCard = lazy(() => import("@/components/viewing/IdentifyVideo").then((module) => ({ default: module.IdentifyCard })));
const LiveStreamFormFields = lazy(() =>
  import("@/components/viewing/LiveStreamForm").then((module) => ({ default: module.LiveStreamForm })),
);

/** Correcting a title's details; see MetadataEditor. */
export function MetadataEditor(props: ComponentProps<typeof MetadataEditorForm>) {
  return (
    <Suspense fallback={null}>
      <MetadataEditorForm {...props} />
    </Suspense>
  );
}

/** Choosing a title's poster or background, for a control that isn't the button below. */
export function ArtworkPickerDialog(props: ComponentProps<typeof ArtworkPickerForm>) {
  return (
    <Suspense fallback={null}>
      <ArtworkPickerForm {...props} />
    </Suspense>
  );
}

/** "Change pictures", for an admin: the picker loads when it's opened. */
export function ArtworkPicker({ ownerType, ownerId }: { ownerType: "movie" | "show"; ownerId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="lg" variant="ghost" onClick={() => setOpen(true)}>
        <ImagePlus className="h-4 w-4" aria-hidden />
        Change pictures
      </Button>
      {open ? <ArtworkPickerDialog ownerType={ownerType} ownerId={ownerId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Still waiting for someone to say which YouTube video it is. */
const UNIDENTIFIED: readonly VideoIdentity[] = ["unchecked", "needs_review", "not_found"];

/** Saying which YouTube video a hand-placed one is: an admin's, while it's unknown. */
export function IdentifyVideo({ video }: { video: VideoDetail }) {
  const { user } = useAuth();
  if (user?.role !== "admin" || !UNIDENTIFIED.includes(video.identity)) return null;
  return (
    <Suspense fallback={null}>
      <IdentifyCard video={video} />
    </Suspense>
  );
}

/** Adding or editing a live stream; see LiveStreamForm. */
export function LiveStreamForm(props: ComponentProps<typeof LiveStreamFormFields>) {
  return (
    <Suspense fallback={null}>
      <LiveStreamFormFields {...props} />
    </Suspense>
  );
}
