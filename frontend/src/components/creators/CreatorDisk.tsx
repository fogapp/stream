import { Link } from "react-router-dom";
import { formatBytes } from "@/lib/bytes";
import { plural } from "@/lib/format";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { CreatorDisk as Disk } from "@/types";

/** What their downloads take, and why something isn't coming. Nothing at all until there's something to say. */
export function CreatorDisk({ disk }: { disk: Disk }) {
  if (disk.used === 0 && disk.coming === 0 && disk.waiting === 0) return null;
  const full = disk.waiting > 0 && disk.folder;
  return (
    <section aria-label="Downloads" className="space-y-2 text-sm">
      <p className="text-muted">
        <span className="font-medium text-foreground">{formatBytes(disk.used)}</span> of {formatBytes(disk.limit)} used
        {disk.coming > 0 ? ` · ${plural(disk.coming, "video")} on the way` : ""}
      </p>
      <ProgressBar value={disk.used / disk.limit} label="Disk used" />
      {disk.folder ? null : (
        <p className="text-warning">
          Nothing can be downloaded yet: choose where YouTube downloads go in{" "}
          <Link to="/settings?tab=youtube" className="underline">
            Settings › YouTube
          </Link>
          .
        </p>
      )}
      {full ? (
        <p className="text-warning">
          {plural(disk.waiting, "video")} waiting for room. Watch some, or give them more space in Edit.
        </p>
      ) : null}
    </section>
  );
}
