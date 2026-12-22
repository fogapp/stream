import { UserRound } from "lucide-react";
import { ArtworkImage } from "@/components/viewing/ArtworkImage";
import { cn } from "@/lib/cn";
import type { ImageInfo } from "@/types";

/** A creator's round picture, Stream's own copy; a figure until there is one. */
export function CreatorAvatar({ image, className, sizes = "4rem", eager }: { image: ImageInfo | null; className?: string; sizes?: string; eager?: boolean }) {
  return (
    <ArtworkImage
      image={image}
      sizes={sizes}
      eager={eager}
      className={cn("h-16 w-16 shrink-0 rounded-full ring-1 ring-border", className)}
      fallback={<UserRound className="h-1/3 w-1/3 text-muted" aria-hidden />}
    />
  );
}

/** A picture straight from YouTube, for someone or something Stream doesn't keep a copy of. */
export function RemoteAvatar({ url, className }: { url: string | null; className?: string }) {
  const shape = cn("h-12 w-12 shrink-0 rounded-full ring-1 ring-border", className);
  return url ? (
    <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy" className={cn(shape, "object-cover")} />
  ) : (
    <span className={cn(shape, "flex items-center justify-center bg-surface-raised")}>
      <UserRound className="h-1/2 w-1/2 text-muted" aria-hidden />
    </span>
  );
}
