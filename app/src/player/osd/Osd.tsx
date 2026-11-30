// The on-screen display (UX §3.6): title, seek bar with opening/ending segments, controls, quality picker.
// Mounted only while it is shown (and 400 ms after, for the fade-out), so its focus nodes exist only then.
import { FocusScope, FocusZone, Focusable, useIsFocused } from "../../focus";
import { t } from "../../i18n/ru";
import { formatTime } from "../../../../shared/util";
import { Button, IconButton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import type { PlayerState } from "../controller";

export interface OsdProps {
  state: PlayerState;
  title?: string;
  /** false while it fades out */
  visible: boolean;
  qualityOpen: boolean;
  onQualityOpen: (open: boolean) => void;
  onToggle: () => void;
  onSeekBy: (deltaS: number) => void;
  onSeekTo: (positionS: number) => void;
  onNext: () => void;
  onAll: () => void;
  onExit: () => void;
  onQuality: (q: number) => void;
}

interface Segment {
  kind: "opening" | "ending";
  fromS: number;
  toS: number;
}

export function segmentsOf(d: PlayerState["details"], durationS: number): Segment[] {
  const out: Segment[] = [];
  if (!d || durationS <= 0) return out;
  if (typeof d.introStartS === "number" && typeof d.introEndS === "number" && d.introEndS > d.introStartS)
    out.push({ kind: "opening", fromS: d.introStartS, toS: Math.min(d.introEndS, durationS) });
  if (typeof d.outroStartS === "number" && d.outroStartS >= 0 && d.outroStartS < durationS)
    out.push({ kind: "ending", fromS: d.outroStartS, toS: durationS });
  return out;
}

/** the share (0..1) of the bar at a click's x */
export function seekFraction(clientX: number, left: number, width: number): number {
  return width > 0 ? Math.max(0, Math.min(1, (clientX - left) / width)) : 0;
}

function pct(x: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, (x / total) * 100)) : 0;
}

export function episodeSubtitle(d: PlayerState["details"]): string {
  if (!d) return "";
  const parts: string[] = [];
  if (typeof d.season === "number") parts.push(t("anime.season", { n: d.season }));
  parts.push(t("anime.episode", { e: d.number }));
  if (d.title) parts.push("«" + d.title + "»");
  return parts.join(t("player.subtitle_sep"));
}

function SeekBar(props: {
  state: PlayerState;
  onSeekBy: (d: number) => void;
  onSeekTo: (s: number) => void;
}) {
  const s = props.state;
  const focused = useIsFocused("p-bar");
  const dur = s.durationS;
  const shown = s.seekTargetS !== null ? s.seekTargetS : s.positionS;
  const p = pct(shown, dur);
  const segs = segmentsOf(s.details, dur);
  let over = "";
  for (const g of segs)
    if (shown >= g.fromS && shown < g.toS)
      over = t(g.kind === "opening" ? "player.opening" : "player.ending");
  return (
    <Focusable
      id="p-bar"
      class="osd-bar"
      role="slider"
      onKey={(k) => {
        if (k === "left") props.onSeekBy(-10);
        else if (k === "right") props.onSeekBy(10);
        else return false;
        return true;
      }}
    >
      <span class="osd-time">{formatTime(shown)}</span>
      <div
        class="osd-track"
        onClick={(e) => {
          // pointer: a click on the bar seeks to that position
          const el = e.currentTarget as HTMLElement;
          const r = el.getBoundingClientRect();
          if (dur > 0 && r.width > 0) props.onSeekTo(seekFraction(e.clientX, r.left, r.width) * dur);
        }}
      >
        {segs.map((g) => (
          <div
            key={g.kind}
            class={"osd-seg is-" + g.kind}
            style={"left:" + pct(g.fromS, dur) + "%;width:" + (pct(g.toS, dur) - pct(g.fromS, dur)) + "%"}
          >
            <span class="osd-seg-label">
              {t(g.kind === "opening" ? "player.opening_short" : "player.ending_short")}
            </span>
          </div>
        ))}
        <div class="osd-fill" style={"transform:scaleX(" + p / 100 + ")"} />
        <div class="osd-thumb" style={"transform:translate3d(" + p + "%,0,0)"}>
          <div class="osd-knob" />
          {focused || s.seekTargetS !== null ? (
            <div class="osd-bubble">
              {formatTime(shown)}
              {over ? " · " + over : ""}
            </div>
          ) : null}
        </div>
      </div>
      <span class="osd-time">{formatTime(dur)}</span>
    </Focusable>
  );
}

function QualityPopup(props: { current: number | null; qualities: number[]; onPick: (q: number) => void }) {
  const list = props.qualities.slice().sort((a, b) => b - a);
  return (
    <FocusScope trap initial={"pq-" + (props.current === null ? list[0] : props.current)}>
      <div class="osd-quality" role="listbox" aria-label={t("player.quality")}>
        <FocusZone id="p-quality-list" kind="column" leave="none">
          {list.map((q) => (
            <Button
              key={q}
              id={"pq-" + q}
              block
              class="osd-qitem"
              autoFocus={q === props.current}
              onEnter={() => props.onPick(q)}
            >
              <span class="osd-qcheck">{q === props.current ? <Icon name="check" size={32} /> : null}</span>
              {q + "p"}
            </Button>
          ))}
        </FocusZone>
      </div>
    </FocusScope>
  );
}

export function Osd(props: OsdProps) {
  const s = props.state;
  const d = s.details;
  const title = (d && d.animeTitle) || props.title || "";
  const hasNext = !!(d && d.nextPath);
  return (
    <div class={"osd" + (props.visible ? " is-visible" : "")}>
      <div class="osd-top">
        <FocusZone id="p-top" kind="row">
          <IconButton id="p-exit" icon="back" label={t("nav.back")} onEnter={props.onExit} />
        </FocusZone>
        <div class="osd-titles">
          <div class="osd-title">{title}</div>
          <div class="osd-sub">{episodeSubtitle(d)}</div>
        </div>
      </div>
      <div class="osd-bottom">
        <FocusZone id="p-seek" kind="row">
          <SeekBar state={s} onSeekBy={props.onSeekBy} onSeekTo={props.onSeekTo} />
        </FocusZone>
        <FocusZone id="p-controls" kind="row">
          <div class="osd-controls">
            <IconButton
              id="p-back10"
              icon="replay10"
              label={t("player.back10")}
              class="osd-btn"
              onEnter={() => props.onSeekBy(-10)}
            />
            <IconButton
              id="p-play"
              icon={s.paused ? "play" : "pause"}
              label={t(s.paused ? "player.play" : "player.pause")}
              class="osd-btn"
              autoFocus
              onEnter={props.onToggle}
            />
            <IconButton
              id="p-fwd10"
              icon="forward10"
              label={t("player.fwd10")}
              class="osd-btn"
              onEnter={() => props.onSeekBy(10)}
            />
            {hasNext ? (
              <Button id="p-next" icon="next" class="osd-btn" onEnter={props.onNext}>
                {t("player.next")}
              </Button>
            ) : null}
            <div class="osd-spacer" />
            <Button id="p-all" class="osd-btn" onEnter={props.onAll}>
              {t("player.all_episodes")}
            </Button>
            <div class="osd-quality-anchor">
              <Button id="p-quality" icon="quality" class="osd-btn" onEnter={() => props.onQualityOpen(true)}>
                {s.quality ? s.quality + "p" : t("player.quality")}
              </Button>
              {props.qualityOpen ? (
                <QualityPopup
                  current={s.quality}
                  qualities={s.qualities}
                  onPick={(q) => {
                    props.onQualityOpen(false);
                    props.onQuality(q);
                  }}
                />
              ) : null}
            </div>
          </div>
        </FocusZone>
      </div>
    </div>
  );
}
