import type { AbrController } from "hls.js/light";

type AbrClass = typeof AbrController;

/** What the subclass reaches into: hls.js keeps these private. */
interface AbrInternals {
  _abandonRulesCheck: ((levelLoaded?: unknown) => void) | null;
  fragCurrent: { stats: LoadStats } | null;
  partCurrent: { stats: LoadStats } | null;
}

interface LoadStats {
  aborted: boolean;
  loaded: number;
  loading: { first: number };
}

/**
 * Whether a fragment request is still waiting for its first byte: the
 * server holds it until the transcoder has made that GOP
 * (Playback::Segments::WAIT), which says nothing about the network.
 */
export function awaitingFirstByte(stats: LoadStats | undefined): boolean {
  return !!stats && !stats.aborted && !stats.loading.first && !(stats.loaded > 0);
}

/**
 * hls.js's ABR controller, except that it doesn't give up on a fragment
 * before its first byte. hls.js (1.7, abr-controller.ts › _abandonRulesCheck)
 * reads a fragment with no bytes yet and a short buffer as a slow network,
 * aborts it and drops to a smaller version — which, for a stream being
 * transcoded, starts another run for that version and makes the next wait
 * longer. Once bytes flow its rules apply as before: a slow download is
 * still a slow network.
 */
export function patientAbr(Base: AbrClass): AbrClass {
  return class PatientAbr extends Base {
    constructor(...args: ConstructorParameters<AbrClass>) {
      super(...args);
      const internals = this as unknown as AbrInternals;
      const check = internals._abandonRulesCheck;
      if (!check) return;
      internals._abandonRulesCheck = (levelLoaded?: unknown) => {
        const current = internals.partCurrent ?? internals.fragCurrent;
        if (awaitingFirstByte(current?.stats)) return;
        check(levelLoaded);
      };
    }
  };
}
