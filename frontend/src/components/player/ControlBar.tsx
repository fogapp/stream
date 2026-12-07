import { FoldHorizontal, RotateCcw, RotateCw, Square, UnfoldHorizontal } from "lucide-react";
import { FullscreenButton, PlayPauseButton, SubtitleMenu, VolumeControl } from "@/components/player/controls";
import { AudioMenu, SettingsMenu } from "@/components/player/PlayerMenus";
import { AtPlayhead, type Playhead } from "@/components/player/playhead";
import { SeekBar } from "@/components/player/SeekBar";
import { subtitleLabel } from "@/components/player/subtitles";
import { PipPicker } from "@/components/pip/PipPicker";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";
import type { AudioPrefs } from "@/lib/playerPrefs";
import type { PlayerSize } from "@/lib/playerSize";
import type { PlayableKind, PlaybackSessionInfo, SubtitleTrack } from "@/types";

/**
 * The player's bottom bar: the seek bar, then play/stop/step, volume, the
 * clock, and the subtitle, audio, picture-in-picture, settings, size and
 * full-screen controls. Everything it changes is the player's own; this
 * only lays it out.
 */
export function ControlBar({
  item,
  session,
  playhead,
  buffered,
  duration,
  invisible,
  playing,
  onTogglePlay,
  onStop,
  onSeek,
  volume,
  subtitleId,
  onSubtitle,
  onAudioTrack,
  settings,
  size,
  onToggleSize,
  fullscreen,
  onToggleFullscreen,
}: {
  item: { kind: PlayableKind; id: string };
  session: PlaybackSessionInfo;
  playhead: Playhead;
  buffered: Playhead;
  duration: number;
  /** Kept in place but hidden (the end screen stands in for it). */
  invisible: boolean;
  playing: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  /** Go there; `now` skips batching (a click on the bar, not a held key). */
  onSeek: (seconds: number, options?: { now?: boolean }) => void;
  volume: { quiet: boolean; level: number; onToggleMute: () => void; onChange: (volume: number) => void };
  subtitleId: string | null;
  /** A subtitle chosen, or none (null). */
  onSubtitle: (track: SubtitleTrack | null) => void;
  onAudioTrack: (index: number) => void;
  settings: {
    rate: number;
    onRate: (rate: number) => void;
    audio: AudioPrefs;
    nightDisabled: boolean;
    onAudio: (change: Partial<AudioPrefs>) => void;
    /** A player in a page: what Full Width means here (null elsewhere). */
    fillWindow: boolean | null;
    onFillWindow: (fill: boolean) => void;
  };
  /** A player in a page: its size, and Normal/Full Width (null elsewhere). */
  size: PlayerSize | null;
  onToggleSize: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  return (
    <div className={cn("pointer-events-auto space-y-2 bg-gradient-to-t from-background/90 to-transparent px-4 pb-4 pt-12 sm:px-6", invisible && "invisible")}>
      <AtPlayhead playhead={playhead}>
        {(current) => (
          <AtPlayhead playhead={buffered}>
            {(loaded) => (
              <SeekBar
                current={current}
                duration={duration}
                buffered={loaded}
                chapters={session.chapters}
                segments={session.segments}
                trickplay={session.trickplay}
                onSeek={(seconds) => onSeek(seconds, { now: true })}
              />
            )}
          </AtPlayhead>
        )}
      </AtPlayhead>
      <div className="flex items-center gap-1 sm:gap-2">
        <PlayPauseButton playing={playing} onToggle={onTogglePlay} />
        <IconButton label="Stop" tooltip={false} size="lg" onClick={onStop}>
          <Square className="h-5 w-5 fill-current" aria-hidden />
        </IconButton>
        <IconButton label="Rewind 10 seconds (j)" tooltip={false} size="lg" onClick={() => onSeek(playhead.get() - 10)}>
          <RotateCcw className="h-5 w-5" aria-hidden />
        </IconButton>
        <IconButton label="Skip forward 10 seconds (l)" tooltip={false} size="lg" onClick={() => onSeek(playhead.get() + 10)}>
          <RotateCw className="h-5 w-5" aria-hidden />
        </IconButton>
        <VolumeControl quiet={volume.quiet} volume={volume.level} onToggleMute={volume.onToggleMute} onVolume={volume.onChange} />
        <span className="ml-2 font-mono text-sm tabular-nums text-muted">
          <AtPlayhead playhead={playhead}>{(current) => formatClock(current)}</AtPlayhead> / {formatClock(duration)}
        </span>
        <span className="flex-1" />
        <SubtitleMenu
          name="subtitle-track"
          tracks={session.subtitles}
          offChecked={subtitleId === null && !session.burned_subtitle}
          checked={(track) => (track.burn ? track.id === session.burned_subtitle : track.id === subtitleId && !session.burned_subtitle)}
          label={(track) => (track.burn ? `${subtitleLabel(track)} (drawn in; converts the video)` : subtitleLabel(track))}
          onOff={() => onSubtitle(null)}
          onPick={onSubtitle}
        />
        <AudioMenu tracks={session.media_file?.audio ?? []} current={session.audio_stream_index} onChoose={onAudioTrack} />
        <PipPicker playing={{ kind: "title", playable: item.kind, id: item.id, title: session.title }} />
        <SettingsMenu
          rate={settings.rate}
          onRate={settings.onRate}
          levelling={settings.audio.levelling}
          night={settings.audio.night}
          nightDisabled={settings.nightDisabled}
          onAudio={settings.onAudio}
          fillWindow={settings.fillWindow}
          onFillWindow={settings.onFillWindow}
        />
        {size ? (
          <IconButton label={size === "normal" ? "Full Width (t)" : "Normal (t)"} tooltip={false} size="lg" onClick={onToggleSize}>
            {size === "normal" ? <UnfoldHorizontal className="h-5 w-5" aria-hidden /> : <FoldHorizontal className="h-5 w-5" aria-hidden />}
          </IconButton>
        ) : null}
        <FullscreenButton fullscreen={fullscreen} onToggle={onToggleFullscreen} />
      </div>
    </div>
  );
}
