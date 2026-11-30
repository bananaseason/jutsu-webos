import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { engine, FocusZone } from "../focus";
import type { FocusZoneProps } from "../focus";
import { pageScrollTarget, clamp } from "../focus/scroll";
import { offsetWithin, setTranslate, uiScale } from "./scrollers";

export interface GridProps<T> {
  /** zone id (unique per screen) */
  id: string;
  items: T[];
  columns: number;
  /** cell size in px at 1920 wide, including the 16 px right margin / label area */
  cellWidth: number;
  cellHeight: number;
  renderItem: (item: T, index: number) => ComponentChildren;
  getKey?: (item: T, index: number) => string | number;
  /** more pages exist: `onNearEnd` fires when focus is within `nearEndLines` lines of the end */
  hasMore?: boolean;
  nearEndLines?: number;
  onNearEnd?: () => void;
  zone?: Omit<FocusZoneProps, "id" | "children">;
  /** render only the lines near the viewport (default: true above 80 items) */
  lazy?: boolean;
  /** extra content after the cells (e.g. «Загружаем ещё…») */
  footer?: ComponentChildren;
  class?: string;
}

/** Poster grid inside its own vertically scrolled viewport (give it a height via CSS/flex). */
export function Grid<T>(props: GridProps<T>) {
  const { items, columns, cellWidth, cellHeight } = props;
  const lazy = props.lazy === undefined ? items.length > 80 : props.lazy;
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  const focusedIdx = useRef(-1);
  const nearEndFor = useRef(-1);
  const [lines, setLines] = useState<[number, number]>([0, 6]);
  const totalLines = Math.ceil(items.length / columns);
  const linePx = () => cellHeight * uiScale();

  const apply = (ny: number) => {
    const v = viewport.current as HTMLDivElement;
    const tr = track.current as HTMLDivElement;
    y.current = clamp(ny, 0, Math.max(0, tr.scrollHeight - v.clientHeight));
    setTranslate(tr, 0, y.current);
    if (lazy) updateLines();
  };

  const updateLines = () => {
    const v = viewport.current as HTMLDivElement;
    const first = Math.floor(y.current / linePx());
    const vis = Math.ceil(v.clientHeight / linePx()) + 1;
    const f = focusedIdx.current < 0 ? first : Math.floor(focusedIdx.current / columns);
    const lo = Math.max(0, Math.min(first, f) - 2);
    const hi = Math.min(totalLines - 1, Math.max(first + vis, f) + 3);
    setLines((o) => (o[0] === lo && o[1] === hi ? o : [lo, hi]));
  };

  useLayoutEffect(() => {
    const el = viewport.current as HTMLDivElement;
    return engine.registerScroller({
      el,
      axis: "y",
      reveal(target) {
        const tr = track.current as HTMLDivElement;
        const cell = (target.closest(".grid-cell") as HTMLElement | null) || target;
        const o = offsetWithin(cell, tr);
        const ny = pageScrollTarget({
          elTop: o.top,
          elBottom: o.top + cell.offsetHeight,
          current: y.current,
          viewH: el.clientHeight,
          inset: 8 * uiScale(),
          contentH: tr.scrollHeight,
          mode: "nearest",
        });
        if (ny !== y.current) apply(ny);
      },
      by(n) {
        apply(y.current + (n * el.clientHeight) / 3);
      },
    });
  });

  useEffect(
    () =>
      engine.onFocusChange((id) => {
        const tr = track.current;
        if (!id || !tr) return;
        const el = tr.querySelector('[data-fid="' + id.replace(/"/g, '\\"') + '"]') as HTMLElement | null;
        if (!el) return;
        const cell = el.closest(".grid-cell") as HTMLElement | null;
        const idx = cell ? parseInt(cell.getAttribute("data-index") || "-1", 10) : -1;
        focusedIdx.current = idx;
        if (lazy) updateLines();
        const lim = items.length - columns * (props.nearEndLines === undefined ? 2 : props.nearEndLines);
        if (props.hasMore && props.onNearEnd && idx >= lim && nearEndFor.current !== items.length) {
          nearEndFor.current = items.length;
          props.onNearEnd();
        }
      }),
    [items.length, lazy, props.hasMore, props.onNearEnd],
  );

  const firstLine = lazy ? lines[0] : 0;
  const lastLine = lazy ? Math.min(lines[1], totalLines - 1) : totalLines - 1;
  const from = firstLine * columns;
  const to = Math.min(items.length - 1, (lastLine + 1) * columns - 1);
  const cells: ComponentChildren[] = [];
  for (let i = from; i <= to; i++) {
    cells.push(
      <div
        class="grid-cell"
        data-index={i}
        key={props.getKey ? props.getKey(items[i], i) : i}
        style={{ width: cellWidth / 16 + "rem", height: cellHeight / 16 + "rem" }}
      >
        {props.renderItem(items[i], i)}
      </div>,
    );
  }

  return (
    <FocusZone id={props.id} kind="grid" {...(props.zone || {})}>
      <div class={"grid-viewport" + (props.class ? " " + props.class : "")} ref={viewport}>
        <div class="grid-track" ref={track} style={{ width: (columns * cellWidth) / 16 + "rem" }}>
          {lazy && firstLine > 0 ? (
            <div class="grid-spacer" style={{ height: (firstLine * cellHeight) / 16 + "rem" }} />
          ) : null}
          {cells}
          {lazy && lastLine < totalLines - 1 ? (
            <div
              class="grid-spacer"
              style={{ height: ((totalLines - 1 - lastLine) * cellHeight) / 16 + "rem" }}
            />
          ) : null}
          {props.footer}
        </div>
      </div>
    </FocusZone>
  );
}
