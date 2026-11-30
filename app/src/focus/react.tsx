// Preact bindings for the focus engine: <FocusScope>, <FocusZone>, <Focusable>, hooks.
import { createContext } from "preact";
import type { ComponentChildren, JSX, RefObject } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { engine } from "./engine";
import type { NavKey, NavSpec, NodeSpec, ZoneSpec } from "./engine";
import type { Dir } from "./geometry";

const ScopeCtx = createContext<string>("root");
const ZoneCtx = createContext<string>("root-zone");

let uid = 0;
export function useUid(prefix: string): string {
  const ref = useRef<string>("");
  if (!ref.current) ref.current = prefix + "-" + ++uid;
  return ref.current;
}

export interface FocusScopeProps {
  /** a trap: only descendants are navigable (dialogs, popups); focus returns to the previous node on unmount */
  trap?: boolean;
  initial?: string;
  children?: ComponentChildren;
}

export function FocusScope(props: FocusScopeProps) {
  const id = useUid("scope");
  useLayoutEffect(
    () => engine.registerScope({ id, trap: props.trap, initial: props.initial }),
    [id, props.trap],
  );
  return <ScopeCtx.Provider value={id}>{props.children}</ScopeCtx.Provider>;
}

export interface FocusZoneProps extends Omit<ZoneSpec, "scope"> {
  children?: ComponentChildren;
}

/** Logical group of focusables (row, grid, tab strip, keyboard...). Renders no element. */
export function FocusZone(props: FocusZoneProps) {
  const scope = useContext(ScopeCtx);
  const { children, ...spec } = props;
  const latest = useRef(spec);
  latest.current = spec;
  useLayoutEffect(
    () =>
      engine.registerZone({
        ...spec,
        scope,
        onEdge: (d, from) => (latest.current.onEdge ? latest.current.onEdge(d, from) : undefined),
      }),
    [spec.id, scope, spec.kind, spec.group, spec.memory, JSON.stringify(spec.leave)],
  );
  return <ZoneCtx.Provider value={spec.id}>{children}</ZoneCtx.Provider>;
}

export interface FocusableOptions {
  id: string;
  onEnter?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onKey?: (key: NavKey) => boolean | void;
  nav?: NavSpec;
  autoFocus?: boolean;
  revealEl?: () => HTMLElement | null;
}

/** Register the element behind the returned ref as a focus target of the enclosing zone. */
export function useFocusable<T extends HTMLElement = HTMLElement>(opts: FocusableOptions): RefObject<T> {
  const ref = useRef<T>(null);
  const zone = useContext(ZoneCtx);
  const latest = useRef(opts);
  latest.current = opts;

  useLayoutEffect(() => {
    const spec: NodeSpec = {
      id: opts.id,
      zone,
      el: ref.current,
      onEnter: () => latest.current.onEnter && latest.current.onEnter(),
      onFocus: () => latest.current.onFocus && latest.current.onFocus(),
      onBlur: () => latest.current.onBlur && latest.current.onBlur(),
      onKey: (k) => (latest.current.onKey ? latest.current.onKey(k) : false),
      autoFocus: opts.autoFocus,
      revealEl: () => (latest.current.revealEl ? latest.current.revealEl() : null),
      get nav() {
        return latest.current.nav;
      },
    } as NodeSpec;
    return engine.registerNode(spec);
  }, [opts.id, zone, opts.autoFocus]);
  return ref;
}

/** Subscribe to the id of the focused node (re-renders on change). Prefer CSS `[data-focus]` where possible. */
export function useFocusedId(): string | null {
  const [id, setId] = useState<string | null>(engine.current);
  useEffect(() => {
    setId(engine.current);
    return engine.onFocusChange((n) => setId(n));
  }, []);
  return id;
}

export function useIsFocused(id: string): boolean {
  return useFocusedId() === id;
}

export type FocusableProps = FocusableOptions & {
  tag?: "div" | "button" | "li" | "span";
  class?: string;
  style?: JSX.CSSProperties | string;
  children?: ComponentChildren;
  role?: string;
  "aria-label"?: string;
  "data-index"?: number;
};

/** A focusable element: click = focus + Enter; focus state is the `data-focus` attribute (see styles). */
export function Focusable(props: FocusableProps) {
  const ref = useFocusable<HTMLElement>(props);
  const Tag = (props.tag || "div") as "div";
  return (
    <Tag
      ref={ref as RefObject<HTMLDivElement>}
      class={"focusable" + (props.class ? " " + props.class : "")}
      style={props.style}
      data-fid={props.id}
      role={props.role as never}
      aria-label={props["aria-label"]}
      onClick={() => {
        engine.focus(props.id, { pointer: true });
        if (props.onEnter) props.onEnter();
      }}
    >
      {props.children}
    </Tag>
  );
}

export type { Dir };
