// The playback / progress state machine (PRODUCT §3.6, §5; ARCHITECTURE §6). Pure: no DOM, no timers, no I/O.
// The caller passes the time and the video state in, and executes the returned commands.
//
// ONE TRACKER PER EPISODE PLAYED. The player must create a new tracker for every episode, the next one included.
// After `leave()` a tracker is dead and returns no commands, so a late tick or a save of the previous episode can
// never carry the old episode's id into the next play (the title that starts within the 37 s window of the old one).
// A quality change = `leave(P)` (its one save) + a new tracker for the same episode with `endMarked: true` when the
// end mark of this play was already sent, so no later save reopens the episode and the end mark is not sent twice.
//
// Caller contract:
//  - `tick(...)` ~4x/s, also while paused/buffering (playing=false), so the "paused > 5 s" save can fire;
//  - `seeked(from, to)` as soon as the viewer's seek is issued (the `seeking` event), before the next tick;
//  - `userInput()` on every key press (the skip/next/cancel methods count as input themselves);
//  - the tracker never touches the network: `save`/`end` go to the bridge.
import { endThresholdS } from "./resume";

export interface TrackerEpisode {
  durationS?: number;
  introStartS?: number;
  introEndS?: number;
  outroStartS?: number;
  nextPath?: string;
}

export interface TrackerSettings {
  skipOpening: boolean;
  skipEnding: boolean;
  autoplay: boolean;
}

export interface TrackerOptions {
  episode: TrackerEpisode;
  settings: TrackerSettings;
  /** Episodes autoplayed in a row before this one with no key press. */
  autoplayChain: number;
  /** The end mark of this play was already sent (a restart of the same play, e.g. after a quality change). */
  endMarked?: boolean;
}

export type TrackerCommand =
  | { type: "save"; positionS: number; endMarked: boolean }
  | { type: "end" }
  | { type: "seek"; toS: number; reason: "skipOpening" }
  | { type: "showSkip"; kind: "opening" | "ending"; untilS: number }
  | { type: "hideSkip" }
  | { type: "countdown"; seconds: number; nextPath: string }
  | { type: "next"; nextPath: string; autoplayed: boolean }
  | { type: "stillWatching" }
  | { type: "finished" }
  /** Autoplay is off and a next episode exists: «Серия закончилась» + «Следующая серия» / «К списку серий». */
  | { type: "endScreen"; nextPath: string };

export interface Tracker {
  /** Begin a play at `startAtS` (the resume point). */
  start(startAtS: number): TrackerCommand[];
  tick(positionS: number, durationS: number, playing: boolean, nowMs: number): TrackerCommand[];
  seeked(fromS: number, toS: number): TrackerCommand[];
  paused(nowMs: number): TrackerCommand[];
  resumed(nowMs: number): TrackerCommand[];
  /** The video's `ended` event. */
  ended(): TrackerCommand[];
  /** Any key press: resets the autoplay chain. */
  userInput(): TrackerCommand[];
  /** Back / app hidden / next / quality change: one save if P > 10; the tracker is dead afterwards. */
  leave(positionS: number): TrackerCommand[];
  /** OK / Red on the shown skip button. */
  skipPressed(): TrackerCommand[];
  /** «Смотреть сейчас» / CH+: go to the next episode now (not autoplayed). */
  nextPressed(): TrackerCommand[];
  /** The 10 s countdown ran out. */
  countdownElapsed(): TrackerCommand[];
  /** «Отмена» / Back during the countdown: the viewer stays, nothing else is auto-triggered. */
  cancelCountdown(): TrackerCommand[];
  /** The viewer answered «Вы ещё смотрите?»: chain reset, the normal end-of-episode flow goes on. */
  confirmStillWatching(): TrackerCommand[];
}

export const SAVE_EVERY_S = 37;
export const PAUSE_SAVE_MS = 5000;
export const MIN_SAVE_POSITION_S = 10;
export const SKIP_TOAST_MS = 8000;
export const COUNTDOWN_S = 10;
export const STILL_WATCHING_AFTER = 3;

const MAX_STEP_S = 5; // a tick-to-tick position advance above this is a jump, not played time
const SEEK_LAND_TOLERANCE_S = 3;
const SEEK_LAND_TIMEOUT_MS = 3000;

function isNum(x: unknown): x is number {
  return typeof x === "number" && isFinite(x);
}

export function createTracker(opts: TrackerOptions): Tracker {
  const ep = opts.episode;
  const st = opts.settings;
  const hasIntro = isNum(ep.introStartS) && isNum(ep.introEndS) && ep.introEndS > ep.introStartS;
  const introStart = hasIntro ? (ep.introStartS as number) : 0;
  const introEnd = hasIntro ? (ep.introEndS as number) : 0;
  const hasOutro = isNum(ep.outroStartS) && ep.outroStartS >= 0;
  const outroStart = hasOutro ? (ep.outroStartS as number) : Infinity;

  let chain = opts.autoplayChain;
  let dead = false;
  let lastPos: number | null = null;
  let played = 0;
  let endMarked = opts.endMarked === true;
  let flowStarted = false; // the end-of-episode flow (countdown/next/finished/...) ran once
  let cancelled = false;
  let stillPending = false;
  let openingAutoDone = false;
  let introEntered = false;
  let outroEntered = false;
  let skipKind: "opening" | "ending" | null = null;
  let skipShownAt = 0;
  let pausedAt: number | null = null;
  let pauseSaved = false;
  let pendingSeekTo: number | null = null;
  let pendingSince: number | null = null;
  let duration = isNum(ep.durationS) && ep.durationS > 0 ? ep.durationS : 0;

  function inIntro(p: number): boolean {
    return hasIntro && p >= introStart && p < introEnd;
  }

  function inOutro(p: number): boolean {
    return hasOutro && p >= outroStart && (duration <= 0 || p < duration);
  }

  function save(cmds: TrackerCommand[], pos: number): void {
    const p = Math.floor(pos);
    if (p > MIN_SAVE_POSITION_S) cmds.push({ type: "save", positionS: p, endMarked });
  }

  function hide(cmds: TrackerCommand[]): void {
    if (skipKind !== null) {
      skipKind = null;
      cmds.push({ type: "hideSkip" });
    }
  }

  function markEnd(cmds: TrackerCommand[]): void {
    if (!endMarked) {
      endMarked = true;
      cmds.push({ type: "end" });
    }
  }

  function reachedEnd(pos: number): boolean {
    return pos >= endThresholdS(duration, ep.outroStartS);
  }

  /** What follows the end: `auto` = no key press involved. */
  function afterEnd(cmds: TrackerCommand[], mode: "auto" | "pressed" | "ended"): void {
    if (flowStarted) return;
    flowStarted = true;
    hide(cmds);
    if (!ep.nextPath) {
      cmds.push({ type: "finished" });
      return;
    }
    if (mode === "pressed") {
      chain = 0;
      cmds.push({ type: "next", nextPath: ep.nextPath, autoplayed: false });
      return;
    }
    if (mode === "auto") {
      if (chain >= STILL_WATCHING_AFTER) {
        stillPending = true;
        cmds.push({ type: "stillWatching" });
      } else cmds.push({ type: "next", nextPath: ep.nextPath, autoplayed: true });
      return;
    }
    // the video ended by itself
    if (!st.autoplay) cmds.push({ type: "endScreen", nextPath: ep.nextPath });
    else if (chain >= STILL_WATCHING_AFTER) {
      stillPending = true;
      cmds.push({ type: "stillWatching" });
    } else cmds.push({ type: "countdown", seconds: COUNTDOWN_S, nextPath: ep.nextPath });
  }

  function onSeek(from: number, to: number): void {
    lastPos = to;
    // the viewer's own rewind into the opening is never undone by the auto-skip
    if (to < from && inIntro(to)) openingAutoDone = true;
  }

  function issueSeek(cmds: TrackerCommand[], toS: number): void {
    cmds.push({ type: "seek", toS, reason: "skipOpening" });
    pendingSeekTo = toS;
    pendingSince = null;
    lastPos = toS;
  }

  const tracker: Tracker = {
    start(startAtS) {
      const cmds: TrackerCommand[] = [];
      if (dead) return cmds;
      const at = isNum(startAtS) && startAtS > 0 ? startAtS : 0;
      lastPos = at;
      if (inIntro(at)) {
        if (st.skipOpening) {
          openingAutoDone = true;
          introEntered = true; // no toast: we are leaving it
          issueSeek(cmds, introEnd);
        }
      }
      return cmds;
    },

    tick(positionS, durationS, playing, nowMs) {
      const cmds: TrackerCommand[] = [];
      if (dead) return cmds;
      const pos = isNum(positionS) && positionS > 0 ? positionS : 0;
      if (isNum(durationS) && durationS > 0) duration = durationS;

      if (pendingSeekTo !== null) {
        if (pendingSince === null) pendingSince = nowMs;
        if (
          Math.abs(pos - pendingSeekTo) <= SEEK_LAND_TOLERANCE_S ||
          nowMs - pendingSince > SEEK_LAND_TIMEOUT_MS
        ) {
          pendingSeekTo = null;
          pendingSince = null;
          lastPos = pos;
        } else return cmds; // the seek we asked for has not landed yet
      }

      // played time: only forward steps of a playing video count; seeks (jumps) do not
      if (lastPos !== null) {
        const d = pos - lastPos;
        if (d < -1)
          onSeek(lastPos, pos); // a rewind nobody told us about
        else if (playing && d > 0 && d <= MAX_STEP_S) played += d;
      }
      lastPos = pos;

      // the end: first of the outro start, the clamped remaining time (and the `ended` event, see ended())
      let skipEndingNow = false;
      if (!endMarked && reachedEnd(pos)) markEnd(cmds);
      if (st.skipEnding && hasOutro && pos >= outroStart && !flowStarted) {
        markEnd(cmds);
        skipEndingNow = true;
      }

      // opening: auto-skip once per play
      let seekIssued = false;
      if (st.skipOpening && !openingAutoDone && inIntro(pos)) {
        openingAutoDone = true;
        introEntered = true;
        hide(cmds);
        issueSeek(cmds, introEnd);
        seekIssued = true;
      }

      if (!seekIssued && !skipEndingNow) {
        // skip toasts: at most 8 s per entry into the window
        if (inIntro(pos)) {
          if (!introEntered) {
            introEntered = true;
            skipKind = "opening";
            skipShownAt = nowMs;
            cmds.push({ type: "showSkip", kind: "opening", untilS: introEnd });
          } else if (skipKind === "opening" && nowMs - skipShownAt >= SKIP_TOAST_MS) hide(cmds);
        } else {
          introEntered = false;
          if (skipKind === "opening") hide(cmds);
        }
        if (!st.skipEnding && !flowStarted) {
          if (inOutro(pos)) {
            if (!outroEntered) {
              outroEntered = true;
              skipKind = "ending";
              skipShownAt = nowMs;
              cmds.push({ type: "showSkip", kind: "ending", untilS: duration > 0 ? duration : Infinity });
            } else if (skipKind === "ending" && nowMs - skipShownAt >= SKIP_TOAST_MS) hide(cmds);
          } else {
            outroEntered = false;
            if (skipKind === "ending") hide(cmds);
          }
        }
      }

      // saves: every 37 s of played time; once when paused > 5 s
      if (played >= SAVE_EVERY_S) {
        played = 0;
        save(cmds, pos);
      }
      if (!playing && pausedAt !== null && !pauseSaved && nowMs - pausedAt > PAUSE_SAVE_MS) {
        pauseSaved = true;
        save(cmds, pos);
      }

      if (skipEndingNow) afterEnd(cmds, "auto");
      return cmds;
    },

    seeked(fromS, toS) {
      if (dead) return [];
      onSeek(fromS, toS);
      if (pendingSeekTo !== null && Math.abs(toS - pendingSeekTo) <= SEEK_LAND_TOLERANCE_S) {
        pendingSeekTo = null;
        pendingSince = null;
      }
      return [];
    },

    paused(nowMs) {
      if (dead) return [];
      pausedAt = nowMs;
      pauseSaved = false;
      return [];
    },

    resumed() {
      if (dead) return [];
      pausedAt = null;
      pauseSaved = false;
      return [];
    },

    ended() {
      const cmds: TrackerCommand[] = [];
      if (dead) return cmds;
      markEnd(cmds);
      afterEnd(cmds, "ended");
      return cmds;
    },

    userInput() {
      if (!dead) chain = 0;
      return [];
    },

    leave(positionS) {
      const cmds: TrackerCommand[] = [];
      if (dead) return cmds;
      dead = true;
      const pos = isNum(positionS) && positionS > 0 ? positionS : 0;
      if (isNum(positionS) && !endMarked && reachedEnd(pos)) markEnd(cmds);
      save(cmds, pos);
      return cmds;
    },

    skipPressed() {
      const cmds: TrackerCommand[] = [];
      if (dead || skipKind === null) return cmds;
      chain = 0;
      if (skipKind === "opening") {
        openingAutoDone = true;
        hide(cmds);
        issueSeek(cmds, introEnd);
        return cmds;
      }
      markEnd(cmds);
      afterEnd(cmds, "pressed");
      return cmds;
    },

    nextPressed() {
      const cmds: TrackerCommand[] = [];
      if (dead || !ep.nextPath) return cmds;
      chain = 0;
      hide(cmds);
      flowStarted = true;
      cmds.push({ type: "next", nextPath: ep.nextPath, autoplayed: false });
      return cmds;
    },

    countdownElapsed() {
      if (dead || cancelled || !ep.nextPath) return [];
      return [{ type: "next", nextPath: ep.nextPath, autoplayed: true }];
    },

    cancelCountdown() {
      if (!dead) {
        cancelled = true;
        chain = 0;
      }
      return [];
    },

    confirmStillWatching() {
      if (dead || !stillPending || !ep.nextPath) return [];
      stillPending = false;
      chain = 0;
      return st.autoplay
        ? [{ type: "countdown", seconds: COUNTDOWN_S, nextPath: ep.nextPath }]
        : [{ type: "endScreen", nextPath: ep.nextPath }];
    },
  };
  return tracker;
}
