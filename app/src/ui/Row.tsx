import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { engine, FocusZone } from "../focus";
import type { FocusZoneProps } from "../focus";
import { rowScrollTarget, visibleWindow, clamp } from "../focus/scroll";
import { Icon } from "./Icon";
import { offsetWithin, px, setTranslate, uiScale } from "./scrollers";

export interface RowProps<T> {
  /** zone id (unique per screen) */
  id: string;
  title?: string;
  items: T[];
  /** distance between item starts in px at 1920 wide (tile width + 16) */
  itemWidth: number;
  /** render one item; it must contain a <Focusable> (PosterCard, EpisodeCard, ...) */
  renderItem: (item: T, index: number) => ComponentChildren;
  getKey?: (item: T, index: number) => string | number;
  /** peer group for anchor-x moves between rows (default "rows") */
  group?: string;
  zone?: Omit<FocusZoneProps, "id" | "children" | "group">;
  /** called once per list length when focus reaches the last 3 items (load more) */
  onNearEnd?: () => void;
  /** shown instead of the track when there are no items (a non-focusable line) */
  empty?: ComponentChildren;
  /** render only items near the viewport above this count (default 40) */
  lazyAbove?: number;
  class?: string;
}

/** Horizontal row: transform-scrolled track, row memory, ≥1 tile left of the focus once scrolled, pointer chevrons. */
export function Row<T>(props: RowProps<T>) {
  const { items, itemWidth } = props;
  const lazy = items.length > (props.lazyAbove === undefined ? 40 : props.lazyAbove);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const titleEl = useRef<HTMLHeadingElement>(null);
  const x = useRef(0);
  const [win, setWin] = useState<[number, number]>([0, Math.min(items.length - 1, 24)]);
  const focusedIdx = useRef(-1);
  const nearEndFor = useRef(-1);
  // pointer chevrons exist only in the directions the row can still scroll
  const [can, setCan] = useState<[boolean, boolean]>([false, false]);
  const syncCan = () => {
    const v = viewport.current;
    const tr = track.current;
    if (!v || !tr) return;
    const max = Math.max(0, tr.scrollWidth - v.clientWidth);
    const next: [boolean, boolean] = [x.current > 1, x.current < max - 1];
    setCan((old) => (old[0] === next[0] && old[1] === next[1] ? old : next));
  };

  const metrics = () => {
    const v = viewport.current as HTMLDivElement;
    const tr = track.current as HTMLDivElement;
    const cs = getComputedStyle(tr);
    return {
      viewW: v.clientWidth,
      padLeft: px(cs.paddingLeft),
      padRight: px(cs.paddingRight),
      contentW: tr.scrollWidth,
    };
  };
  const pitchPx = () => itemWidth * uiScale();

  const apply = (nx: number) => {
    const m = metrics();
    x.current = clamp(nx, 0, Math.max(0, m.contentW - m.viewW));
    setTranslate(track.current as HTMLDivElement, x.current, 0);
    if (lazy) updateWindow();
    syncCan();
  };

  const updateWindow = () => {
    const m = metrics();
    const first = Math.floor(x.current / pitchPx());
    const count = Math.ceil(m.viewW / pitchPx());
    const w = visibleWindow({
      total: items.length,
      firstVisible: first,
      visibleCount: count,
      focused: focusedIdx.current,
      before: 6,
      after: 8,
    });
    setWin((old) => (old[0] === w[0] && old[1] === w[1] ? old : w));
  };

  useLayoutEffect(() => {
    const el = viewport.current as HTMLDivElement;
    return engine.registerScroller({
      el,
      axis: "x",
      reveal(target) {
        const tr = track.current as HTMLDivElement;
        const o = offsetWithin(target, tr);
        const m = metrics();
        const cell = target.closest(".row-cell") as HTMLElement | null;
        const w = cell ? cell.offsetWidth : target.offsetWidth;
        const nx = rowScrollTarget({
          elLeft: cell ? offsetWithin(cell, tr).left : o.left,
          elWidth: w,
          current: x.current,
          viewW: m.viewW,
          padLeft: m.padLeft,
          padRight: m.padRight,
          pitch: pitchPx(),
          contentW: m.contentW,
        });
        if (nx !== x.current) apply(nx);
      },
      by(n) {
        apply(x.current + n * pitchPx());
      },
    });
  });

  // track which item of this row is focused (lazy window, near-end callback)
  useEffect(
    () =>
      engine.onFocusChange((id) => {
        const tr = track.current;
        if (!id || !tr) return;
        const el = tr.querySelector('[data-fid="' + id.replace(/"/g, '\\"') + '"]') as HTMLElement | null;
        if (!el) return;
        const cell = el.closest(".row-cell") as HTMLElement | null;
        const idx = cell ? parseInt(cell.getAttribute("data-index") || "-1", 10) : -1;
        focusedIdx.current = idx;
        if (lazy) updateWindow();
        if (props.onNearEnd && idx >= items.length - 3 && nearEndFor.current !== items.length) {
          nearEndFor.current = items.length;
          props.onNearEnd();
        }
      }),
    [items.length, lazy],
  );

  // edge feedback: a short nudge of the title
  useEffect(
    () =>
      engine.onBounce((zone, dir) => {
        const t = titleEl.current;
        if (zone !== props.id || !t || (dir !== "left" && dir !== "right")) return;
        t.classList.add("nudge-" + dir);
        setTimeout(() => t.classList.remove("nudge-" + dir), 100);
      }),
    [props.id],
  );

  // keep the offset valid when the list shrinks
  useLayoutEffect(() => {
    if (viewport.current && x.current > 0) apply(x.current);
    else syncCan();
  }, [items.length]);

  const range: [number, number] = lazy
    ? [Math.max(0, win[0]), Math.min(items.length - 1, win[1])]
    : [0, items.length - 1];
  const cells: ComponentChildren[] = [];
  for (let i = range[0]; i <= range[1]; i++) {
    const item = items[i];
    cells.push(
      <div
        class="row-cell"
        data-index={i}
        key={props.getKey ? props.getKey(item, i) : i}
        style={{ width: itemWidth / 16 + "rem" }}
      >
        {props.renderItem(item, i)}
      </div>,
    );
  }

  return (
    <section class={"row" + (props.class ? " " + props.class : "")}>
      {props.title ? (
        <h2 class="row-title" ref={titleEl}>
          {props.title}
        </h2>
      ) : null}
      {items.length === 0 ? (
        <div class="row-empty">{props.empty}</div>
      ) : (
        <FocusZone id={props.id} kind="row" group={props.group || "rows"} {...(props.zone || {})}>
          <div class="row-viewport" ref={viewport}>
            <div class="row-track" ref={track}>
              {lazy && range[0] > 0 ? (
                <div class="row-spacer" style={{ width: (range[0] * itemWidth) / 16 + "rem" }} />
              ) : null}
              {cells}
              {lazy && range[1] < items.length - 1 ? (
                <div
                  class="row-spacer"
                  style={{ width: ((items.length - 1 - range[1]) * itemWidth) / 16 + "rem" }}
                />
              ) : null}
            </div>
            {can[0] ? (
              <div class="row-chev row-chev-left" onClick={() => apply(x.current - 5 * pitchPx())}>
                <Icon name="chev-left" size={40} />
              </div>
            ) : null}
            {can[1] ? (
              <div class="row-chev row-chev-right" onClick={() => apply(x.current + 5 * pitchPx())}>
                <Icon name="chev-right" size={40} />
              </div>
            ) : null}
          </div>
        </FocusZone>
      )}
    </section>
  );
}
