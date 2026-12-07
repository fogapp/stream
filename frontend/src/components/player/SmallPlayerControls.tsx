import { Link } from "react-router-dom";
import { Expand, X } from "lucide-react";
import { MINI_BUTTON } from "@/components/player/FrameCorners";
import { MiniTransport } from "@/components/player/MiniTransport";
import { AtProgress, type Playhead } from "@/components/player/playhead";
import { PipControls } from "@/components/pip/PipControls";
import { IconButton } from "@/components/ui/IconButton";
import type { PipAudio } from "@/lib/pip";

interface Transport {
  playing: boolean;
  playhead: Playhead;
  duration: number;
  onToggle: () => void;
  /** Jump this many seconds from where it is. */
  onStep: (seconds: number) => void;
}

/** The inset over another picture: whose sound, Swap, Close, and play/step. */
export function InsetControls({
  title,
  subtitle,
  audio,
  heard,
  onAudio,
  onSwap,
  onClose,
  transport,
}: {
  title: string;
  subtitle: string | null;
  audio: PipAudio;
  heard: boolean;
  onAudio: (audio: PipAudio) => void;
  onSwap: () => void;
  onClose: () => void;
  transport: Transport;
}) {
  return (
    <AtProgress playhead={transport.playhead} duration={transport.duration}>
      {(progress) => (
        <PipControls title={title} subtitle={subtitle} audio={audio} heard={heard} onAudio={onAudio} onSwap={onSwap} onClose={onClose} progress={progress}>
          <MiniTransport playing={transport.playing} onToggle={transport.onToggle} onStep={transport.onStep} />
        </PipControls>
      )}
    </AtProgress>
  );
}

/** The corner player's overlay, shown on hover or focus: its title, Expand, Close, play/step and progress. */
export function CornerControls({
  title,
  subtitle,
  backPath,
  onExpand,
  onClose,
  transport,
}: {
  title: string;
  subtitle: string | null;
  backPath: string;
  onExpand?: () => void;
  onClose: () => void;
  transport: Transport;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-background/90 via-background/20 to-background/90 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
      <div className="pointer-events-auto flex items-center gap-1 p-2">
        <Link
          to={backPath}
          draggable={false}
          title={subtitle ? `${title} · ${subtitle}` : title}
          className="min-w-0 flex-1 truncate px-1 text-sm font-semibold text-foreground drop-shadow hover:underline"
        >
          {title}
        </Link>
        <IconButton label="Expand" tooltip={false} className={MINI_BUTTON} onClick={onExpand}>
          <Expand className="h-4 w-4" aria-hidden />
        </IconButton>
        <IconButton label="Close player" tooltip={false} className={MINI_BUTTON} onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </IconButton>
      </div>
      <div className="pointer-events-auto flex items-center justify-center gap-3 pb-2">
        <MiniTransport playing={transport.playing} onToggle={transport.onToggle} onStep={transport.onStep} />
      </div>
      <div className="h-0.5 bg-foreground/20">
        <AtProgress playhead={transport.playhead} duration={transport.duration}>
          {(progress) => <div className="h-full bg-primary" style={{ width: `${progress * 100}%` }} />}
        </AtProgress>
      </div>
    </div>
  );
}
