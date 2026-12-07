/**
 * The player's remembered sound settings (levelling, night mode) and how many
 * episodes have played on in a row untouched — for Still watching?.
 */
export interface AudioPrefs {
  levelling: boolean;
  night: boolean;
}

const AUDIO_KEY = "stream_audio";
const BINGE_KEY = "stream_binge";

/** Levelling on and night mode off unless chosen otherwise. */
export function storedAudio(): AudioPrefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(AUDIO_KEY) ?? "{}") as Partial<AudioPrefs>;
    return { levelling: parsed.levelling ?? true, night: parsed.night ?? false };
  } catch {
    return { levelling: true, night: false };
  }
}

export function storeAudio(prefs: AudioPrefs) {
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify(prefs));
  } catch {
    // A nicety.
  }
}

/** Episodes played on by themselves in a row, this tab. */
export function bingeCount(): number {
  try {
    return Number(sessionStorage.getItem(BINGE_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function setBingeCount(value: number) {
  try {
    sessionStorage.setItem(BINGE_KEY, String(value));
  } catch {
    // A nicety.
  }
}
