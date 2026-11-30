import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { engine } from "../focus";
import { pageScrollTarget, clamp } from "../focus/scroll";
import { offsetWithin, setTranslate, uiScale } from "./scrollers";

export interface PageProps {
  /** "nearest": scroll just enough to show the focused row/line with `inset` margin (default);
   * "top": the revealed element's top goes to `inset` (Home: row title at y 150) */
  mode?: "nearest" | "top";
  /** px at 1920 wide (default 54) */
  inset?: number;
  class?: string;
  children?: ComponentChildren;
  /** called after each scroll with the new offset (px) */
  onScroll?: (y: number) => void;
}

/** Vertical page: fills its parent, content moves with translate3d. Focused items reveal themselves
 * (a Focusable can pass `revealEl` to reveal a whole row instead of the tile). */
export function Page(props: PageProps) {
  const view = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  const latest = useRef(props);
  latest.current = props;

  const apply = (ny: number) => {
    const v = view.current as HTMLDivElement;
    const i = inner.current as HTMLDivElement;
    y.current = clamp(ny, 0, Math.max(0, i.scrollHeight - v.clientHeight));
    setTranslate(i, 0, y.current);
    if (latest.current.onScroll) latest.current.onScroll(y.current);
  };

  useLayoutEffect(() => {
    const v = view.current as HTMLDivElement;
    return engine.registerScroller({
      el: v,
      axis: "y",
      reveal(target) {
        const i = inner.current as HTMLDivElement;
        const o = offsetWithin(target, i);
        const mode = latest.current.mode || "nearest";
        const ny = pageScrollTarget({
          elTop: o.top,
          elBottom: o.top + target.offsetHeight,
          current: y.current,
          viewH: v.clientHeight,
          inset: (latest.current.inset === undefined ? 54 : latest.current.inset) * uiScale(),
          contentH: i.scrollHeight,
          mode,
        });
        if (ny !== y.current) apply(ny);
      },
      by(n) {
        apply(y.current + (n * v.clientHeight) / 3);
      },
    });
  }, []);

  return (
    <div class={"page" + (props.class ? " " + props.class : "")} ref={view}>
      <div class="page-inner" ref={inner}>
        {props.children}
      </div>
    </div>
  );
}
