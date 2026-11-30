// The player screen (docs/UX.md §3.6, docs/PRODUCT.md §3.6). Props: {path, slug?, title?, autoplayChain?}.
// Pushed by the anime page / Home tiles; the next episode replaces it (nav.replace) with autoplayChain carried over.
import "../styles/player.css";
import { useEffect, useRef, useState } from "preact/hooks";
import { engine } from "../focus";
import { t } from "../i18n/ru";
import { nav } from "../nav";
import { call, subscribe } from "../platform/bridge";
import { onKey } from "../platform/keys";
import type { KeyInfo } from "../platform/keys";
import { storage } from "../platform/storage";
import { ErrorState } from "../ui/ErrorState";
import { Spinner, toast } from "../ui/Feedback";
import { useLifecycle } from "../ui/hooks";
import { PlayerController } from "./controller";
import type { ControllerDeps, PlayerState, VideoLike } from "./controller";
import { EndScreen } from "./osd/EndScreen";
import { NextCard } from "./osd/NextCard";
import { Osd } from "./osd/Osd";
import { SignInState } from "./osd/SignInState";
import { SkipToast } from "./osd/SkipToast";
import { StillWatching } from "./osd/StillWatching";

export interface PlayerProps {
  path: string;
  slug?: string;
  title?: string;
  /** episodes autoplayed in a row before this one, with no key press */
  autoplayChain?: number;
  /** the episode the player was opened with (where the anime page returns focus after an autoplay chain) */
  firstPath?: string;
  /** start at 0:00, ignoring the site's saved position (deep link `fromStart`, e.g. «шестую серию сначала») */
  fromStart?: boolean;
}

// desktop dev only (`__DEV__` is false in production builds): lets a headless browser open the player with props
if (__DEV__) (window as unknown as { __jutsuNav?: typeof nav }).__jutsuNav = nav;

export const OSD_HIDE_PLAYING_MS = 5000;
export const OSD_HIDE_PAUSED_MS = 10000;
const OSD_FADE_MS = 400;
/** OLED: a screen that waits for the viewer (end of the last episode, «Вы ещё смотрите?») goes black after this … */
export const IDLE_DIM_MS = 60 * 1000;
/** … and the player leaves for the anime page after this, without a key press */
export const IDLE_LEAVE_MS = 10 * 60 * 1000;

// ONE <video> element for the whole app life (docs/SPIKES.md: only one element decodes at a time). It is moved into
// the player screen on mount and emptied on unmount; the next episode's screen takes the same element.
let videoEl: HTMLVideoElement | null = null;
function sharedVideo(): HTMLVideoElement {
  if (!videoEl) {
    videoEl = document.createElement("video");
    videoEl.className = "player-video";
    videoEl.setAttribute("preload", "auto");
    videoEl.setAttribute("playsinline", "");
  }
  return videoEl;
}

function slugOf(path: string, props: PlayerProps, state: PlayerState | null): string {
  return (state && state.details && state.details.slug) || props.slug || path.split("/")[0];
}

/** Leave for the anime page: Back to it when it is right below (focus restored), else open it in place. */
function toAnimePage(slug: string, path: string, firstPath: string, focusPath?: string): void {
  const stack = nav.stack();
  const below = stack.length > 1 ? stack[stack.length - 2] : null;
  if (below && below.name === "anime" && below.props.slug === slug) {
    if (focusPath || path !== firstPath) {
      // an autoplay chain moved on (or the next-episode card was dismissed): the page opens focused on that episode
      below.snapshot = null;
      below.props = { ...below.props, episodePath: focusPath || path };
    }
    nav.back();
    return;
  }
  nav.replace("anime", { slug, episodePath: focusPath || path });
}

export function Player(props: PlayerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctlRef = useRef<PlayerController | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [osdOn, setOsdOn] = useState(false); // shown
  const [osdMounted, setOsdMounted] = useState(false); // shown or fading out
  const [qualityOpen, setQualityOpen] = useState(false);
  const osdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [idle, setIdle] = useState(false);
  const live = useRef({ state, osdOn, qualityOpen, idle });
  live.current = { state, osdOn, qualityOpen, idle };
  const exitRef = useRef<() => void>(() => undefined);
  const wakeRef = useRef<() => boolean>(() => false);
  const mouseQuietUntil = useRef(0);
  const firstPath = props.firstPath || props.path;

  const slug = () => slugOf(props.path, props, live.current.state);
  const currentPath = () =>
    live.current.state && live.current.state.details ? live.current.state.details.path : props.path;
  const exit = () => {
    const c = ctlRef.current;
    const dead = !!live.current.state && live.current.state.sessionDead;
    if (c) c.leave();
    toAnimePage(slug(), currentPath(), firstPath);
    // US-20: the session is dead and could not be renewed silently: sign-in opens, the progress waits for it
    if (dead) nav.push("login", { onDone: () => nav.back() });
  };

  exitRef.current = exit;

  // ---- OSD show / hide ------------------------------------------------------------------------------------------
  const armOsd = () => {
    if (osdTimer.current) clearTimeout(osdTimer.current);
    const s = live.current.state;
    const ms = s && s.paused ? OSD_HIDE_PAUSED_MS : OSD_HIDE_PLAYING_MS;
    osdTimer.current = setTimeout(() => {
      if (live.current.qualityOpen) return armOsd();
      hideOsd();
    }, ms);
  };
  const showOsd = () => {
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    fadeTimer.current = null;
    setOsdMounted(true);
    setOsdOn(true);
    armOsd();
  };
  const hideOsd = () => {
    if (osdTimer.current) clearTimeout(osdTimer.current);
    osdTimer.current = null;
    setQualityOpen(false);
    setOsdOn(false);
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    fadeTimer.current = setTimeout(() => setOsdMounted(false), OSD_FADE_MS);
  };

  // ---- controller lifecycle -------------------------------------------------------------------------------------
  useEffect(() => {
    const video = sharedVideo();
    const host = hostRef.current as HTMLDivElement;
    host.insertBefore(video, host.firstChild);
    const deps: ControllerDeps = {
      call,
      subscribe,
      settings: () => storage.getSettings(),
      saveQuality: (q) => void storage.setSettings({ quality: q as 1080 | 720 | 480 | 360 }),
      notify: (text, ms) => toast.show(text, ms),
      now: () => Date.now(),
      userAgent: navigator.userAgent,
      log: (m) => {
        if (typeof console !== "undefined") console.warn(m);
      },
      // PRODUCT §5.9 / US-20: the same silent sign-in the bridge does on `login_required`, for a refused progress mark
      reauth: () => {
        const cred = storage.getCred();
        if (!cred) return Promise.resolve(false);
        return call("login", { login: cred.login, password: cred.password, session: { cookies: [] } }).then(
          () => true,
          () => false,
        );
      },
    };
    const ctl = new PlayerController(video as unknown as VideoLike, deps, {
      path: props.path,
      autoplayChain: props.autoplayChain || 0,
      fromStart: !!props.fromStart,
      onNext: (nextPath, chain) =>
        nav.replace("player", { path: nextPath, slug: slug(), autoplayChain: chain, firstPath }),
      onToAnime: (focusPath) => toAnimePage(slug(), currentPath(), firstPath, focusPath),
    });
    ctlRef.current = ctl;
    setState(ctl.getState());
    const off = ctl.subscribe((s) => setState(s));
    void ctl.start();
    return () => {
      off();
      ctl.leave();
      ctlRef.current = null;
      if (osdTimer.current) clearTimeout(osdTimer.current);
      if (fadeTimer.current) clearTimeout(fadeTimer.current);
      if (video.parentNode === host) host.removeChild(video);
    };
  }, []);

  // the app went to the background: pause + one save; it comes back paused and the OSD says so
  useLifecycle({
    onHide: () => {
      const c = ctlRef.current;
      if (c) c.hide();
    },
    onShow: () => showOsd(),
  });

  // focus: the OSD opens on play/pause (or on «Пропустить» while its toast shows)
  const skipKind = state && state.skip ? state.skip.kind : null;
  useEffect(() => {
    if (!osdMounted || !osdOn) return;
    engine.focus(skipKind ? "p-skip" : "p-play");
  }, [osdOn, osdMounted, skipKind !== null]);

  // a paused video keeps the OSD only 10 s
  const paused = state ? state.paused : false;
  useEffect(() => {
    if (live.current.osdOn) armOsd();
  }, [paused]);

  // OLED: a still screen that waits for the viewer dims after a minute and the player leaves after ten
  const waiting = !!state && state.phase === "ready" && (state.stillWatching || !!state.endScreen);
  useEffect(() => {
    if (!waiting) {
      setIdle(false);
      wakeRef.current = () => false;
      return undefined;
    }
    let dim: ReturnType<typeof setTimeout> | null = null;
    let leave: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (dim) clearTimeout(dim);
      if (leave) clearTimeout(leave);
      dim = setTimeout(() => setIdle(true), IDLE_DIM_MS);
      leave = setTimeout(() => exitRef.current(), IDLE_LEAVE_MS);
    };
    arm();
    wakeRef.current = () => {
      const was = live.current.idle;
      setIdle(false);
      arm();
      return was;
    };
    return () => {
      if (dim) clearTimeout(dim);
      if (leave) clearTimeout(leave);
      wakeRef.current = () => false;
    };
  }, [waiting]);

  // ---- keys -----------------------------------------------------------------------------------------------------
  useEffect(
    () =>
      onKey((k: KeyInfo) => {
        const c = ctlRef.current;
        const { state: st, osdOn: osd, qualityOpen: qOpen } = live.current;
        if (!c) return false;
        // the first key on a blanked screen only wakes it
        if (wakeRef.current()) return true;
        const playing = !!st && st.phase === "ready" && !st.stillWatching && !st.countdown && !st.endScreen;
        if (!playing) {
          if (k.key === "back" || k.key === "stop") {
            if (st && st.countdown) c.cancelCountdown();
            else exit();
            return true;
          }
          return false;
        }
        c.userInput();
        switch (k.key) {
          case "back":
            if (qOpen) setQualityOpen(false);
            else if (osd) hideOsd();
            else exit();
            return true;
          case "stop":
            exit();
            return true;
          case "play":
            c.play();
            showOsd();
            return true;
          case "pause":
            c.pause();
            showOsd();
            return true;
          case "ff":
            c.seekBy(30);
            showOsd();
            return true;
          case "rw":
            c.seekBy(-30);
            showOsd();
            return true;
          case "chUp":
            c.nextNow();
            return true;
          case "chDown":
            c.restart();
            showOsd();
            return true;
          case "red":
            return c.skip();
          case "enter":
            if (osd) {
              armOsd();
              return false; // the focused OSD control acts
            }
            if (!c.skip()) {
              c.togglePause();
              showOsd();
            }
            return true;
          case "left":
          case "right":
            if (osd) {
              armOsd();
              return false; // focus navigation (the bar seeks on its own)
            }
            showOsd();
            c.seekKey(k.key === "left" ? -1 : 1, k.repeat);
            return true;
          case "up":
          case "down":
            if (osd) {
              armOsd();
              return false;
            }
            showOsd();
            return true;
          default:
            return false;
        }
      }, "before"),
    [],
  );

  // ---- render ---------------------------------------------------------------------------------------------------
  const ctl = ctlRef.current;
  let body;
  if (!state || state.phase === "loading") {
    body = (
      <div class="player-center">
        <Spinner size={96} />
        <div class="player-loading-text">{t("player.loading")}</div>
      </div>
    );
  } else if (state.phase === "error" && state.error) {
    const code = state.error.code;
    // an anonymous viewer is not «signed out»: the episode simply needs an account
    body =
      code === "login_required" && storage.getAnon() ? (
        <SignInState onSignIn={() => nav.push("login", { onDone: () => nav.back() })} onBack={exit} />
      ) : (
        <ErrorState
          code={code}
          kind={state.error.kind}
          onRetry={() => ctl && ctl.retry()}
          onBack={exit}
          onAction={() => {
            if (code === "login_required") nav.push("login", { onDone: () => nav.back() });
            else exit();
          }}
        />
      );
  }

  const ready = !!state && state.phase === "ready";
  const flow = ready && state ? state : null;
  return (
    <div
      class={
        "player" +
        (osdOn ? " has-osd" : "") +
        (flow && !flow.paused ? " is-playing" : "") +
        (idle ? " is-idle" : "")
      }
      onMouseMove={() => {
        wakeRef.current();
        const st = live.current.state;
        if (
          st &&
          st.phase === "ready" &&
          !st.countdown &&
          !st.endScreen &&
          !st.stillWatching &&
          Date.now() >= mouseQuietUntil.current
        )
          showOsd();
      }}
      onClick={(e) => {
        // pointer: a click on the picture toggles the OSD (controls and cards handle their own clicks)
        const st = live.current.state;
        if (!st || st.phase !== "ready" || st.countdown || st.endScreen || st.stillWatching) return;
        const el = e.target as HTMLElement | null;
        if (el && el.closest && el.closest(".osd-top, .osd-bottom, .skip-toast, .player-overlay")) return;
        if (live.current.osdOn) {
          mouseQuietUntil.current = Date.now() + 1000; // pointer jitter right after the click must not bring it back
          hideOsd();
        } else showOsd();
      }}
    >
      <div class="player-host" ref={hostRef} />
      {flow && (flow.buffering || flow.switching) ? (
        <div class="player-center player-buffering">
          <Spinner size={64} />
          {flow.switching ? <div class="player-loading-text">{t("player.loading")}</div> : null}
        </div>
      ) : null}
      {flow && !flow.countdown && !flow.endScreen && !flow.stillWatching && osdMounted ? (
        <Osd
          state={flow}
          title={props.title}
          visible={osdOn}
          qualityOpen={qualityOpen}
          onQualityOpen={(o) => {
            setQualityOpen(o);
            if (o) armOsd();
          }}
          onToggle={() => ctl && ctl.togglePause()}
          onSeekBy={(d) => ctl && ctl.seekBy(d)}
          onSeekTo={(s) => ctl && ctl.seekTo(s)}
          onNext={() => ctl && ctl.nextNow()}
          onAll={exit}
          onExit={exit}
          onQuality={(q) => ctl && ctl.setQuality(q)}
        />
      ) : null}
      {flow && !flow.countdown && !flow.endScreen && !flow.stillWatching ? (
        <SkipToast
          kind={flow.skip ? flow.skip.kind : null}
          osdOpen={osdOn}
          onSkip={() => ctl && ctl.skip()}
        />
      ) : null}
      {flow && flow.countdown ? (
        <NextCard
          left={flow.countdown.left}
          total={flow.countdown.total}
          nextPath={flow.countdown.nextPath}
          poster={flow.details ? flow.details.poster : undefined}
          onNow={() => ctl && ctl.nextNow()}
          onCancel={() => ctl && ctl.cancelCountdown()}
        />
      ) : null}
      {flow && flow.endScreen ? (
        <EndScreen nextPath={flow.endScreen.nextPath} onNext={() => ctl && ctl.nextNow()} onList={exit} />
      ) : null}
      {flow && flow.stillWatching ? (
        <StillWatching onYes={() => ctl && ctl.confirmStillWatching()} onList={exit} />
      ) : null}
      {body ? <div class="player-overlay">{body}</div> : null}
    </div>
  );
}
