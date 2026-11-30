// Voice input. webOS gives apps no voice API: the system writes dictated text into the FOCUSED NATIVE text input
// (the mic key of the system virtual keyboard / the Magic Remote mic), see docs/PLATFORM.md §1 and ARCHITECTURE §8.
// So voice.start() focuses a real <input type="search"> and reports what lands in it. In desktop dev, the Web Speech
// API is used when the browser has it.
import { engine } from "../focus/engine";
import { isWebOS } from "./env";
import { onKey } from "./keys";

export type VoiceState = "idle" | "listening" | "processing" | "error";

interface SpeechRec {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

let cleanup: (() => void) | null = null;

function hasWebSpeech(): boolean {
  return typeof window !== "undefined" && !!window.webkitSpeechRecognition;
}

export const voice = {
  /** true on webOS (the system dictation path); in desktop dev only with webkitSpeechRecognition */
  available(): boolean {
    return isWebOS || hasWebSpeech();
  },

  /**
   * Start listening. `inputEl` is the screen's real, focusable <input type="search"> (it may be visually hidden):
   * focusing it opens the system keyboard whose mic key (or the remote's mic) dictates into it. `onText` gets the
   * current text on every input/change; `onState` reports listening / idle / error. Back closes the system keyboard
   * and focuses `returnFocusId`.
   */
  start(
    inputEl: HTMLInputElement | null,
    onText: (text: string) => void,
    onState?: (s: VoiceState) => void,
    /** focus-engine node that gets the focus back when Back closes the system keyboard (the mic key/button) */
    returnFocusId?: string,
  ): void {
    voice.stop();
    const state = onState || (() => undefined);
    if (isWebOS && inputEl) {
      const onInput = () => onText(inputEl.value);
      const onBlur = () => state("idle");
      inputEl.addEventListener("input", onInput);
      inputEl.addEventListener("change", onInput);
      inputEl.addEventListener("blur", onBlur);
      // Back while the system keyboard is open closes it (blur) and returns to the mic key instead of leaving the screen
      const offBack = onKey((k) => {
        if (k.key !== "back") return false;
        voice.stop();
        state("idle");
        if (returnFocusId) engine.focus(returnFocusId);
        return true;
      }, "before");
      cleanup = () => {
        offBack();
        inputEl.removeEventListener("input", onInput);
        inputEl.removeEventListener("change", onInput);
        inputEl.removeEventListener("blur", onBlur);
        try {
          inputEl.blur();
        } catch {
          /* ignore */
        }
      };
      inputEl.value = "";
      inputEl.focus();
      state("listening");
      return;
    }
    if (hasWebSpeech()) {
      const Ctor = window.webkitSpeechRecognition as unknown as new () => SpeechRec;
      const rec = new Ctor();
      rec.lang = "ru-RU";
      rec.interimResults = false;
      rec.onresult = (e) => {
        state("processing");
        const text = e.results[0] && e.results[0][0] ? e.results[0][0].transcript : "";
        if (text) onText(text);
        state("idle");
      };
      rec.onerror = () => state("error");
      rec.onend = () => state("idle");
      cleanup = () => {
        rec.onresult = rec.onerror = rec.onend = null;
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      };
      rec.start();
      state("listening");
      return;
    }
    state("error");
  },

  /** stop listening; blurs the real input (closes the system keyboard) */
  stop(): void {
    if (cleanup) {
      const c = cleanup;
      cleanup = null;
      c();
    }
  },
};
