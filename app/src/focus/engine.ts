// Spatial-navigation engine (UX §2). DOM-light: nodes carry an element (or a rect getter in tests); everything
// decisive lives in geometry.ts. One singleton `engine` serves the app; tests build their own FocusEngine.
import { cx, pickDirectional, pickNearest, toRect } from "./geometry";
import type { Candidate, Dir, Rect } from "./geometry";

export type NavTarget = string | { zone: string } | null | undefined;
export type NavSpec = Partial<Record<Dir, NavTarget | (() => NavTarget)>>;
export type NavKey = Dir | "enter";

export interface NodeSpec {
  id: string;
  zone: string;
  el?: HTMLElement | null;
  /** test hook / custom geometry */
  getRect?: () => Rect;
  onEnter?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** first look at a direction key while this node is focused; return true to consume */
  onKey?: (key: NavKey) => boolean | void;
  /** explicit neighbours; override geometry */
  nav?: NavSpec;
  autoFocus?: boolean;
  /** element to reveal for vertical (page) scrolling instead of the node itself, e.g. the whole row */
  revealEl?: () => HTMLElement | null;
}

export interface ZoneSpec {
  id: string;
  scope?: string;
  kind?: "row" | "grid" | "column" | "free";
  /** zones with the same group are peers: moving between them uses the anchor x, not row memory */
  group?: string;
  /** directions in which focus may leave the zone (default by kind) */
  leave?: Dir[] | "all" | "none";
  /** remember the last focused node and restore it when entering from a non-peer (default true) */
  memory?: boolean;
  /** at a zone edge, before geometry: return a target to jump to */
  onEdge?: (dir: Dir, fromId: string) => NavTarget;
}

export interface ScopeSpec {
  id: string;
  /** a trap: only its zones are navigable while it is mounted (dialogs, popups) */
  trap?: boolean;
  initial?: string;
}

export interface Scroller {
  el: HTMLElement;
  axis: "x" | "y";
  /** bring `target` into view; `el` is the focused element itself */
  reveal(target: HTMLElement): void;
  /** wheel: scroll by n notches (negative = back) */
  by(notches: number): void;
}

export interface FocusSnapshot {
  current: string | null;
  anchorX: number | null;
  zones: Record<string, string>;
}

interface ZoneRec {
  id: string;
  spec: ZoneSpec;
  declared: boolean;
  nodes: Set<string>;
  lastId: string | null;
  /** DOM order as of the last focus change: lists are unmounted item by item, so the focused item's index is read from here */
  order: string[];
}

interface ScopeRec {
  spec: ScopeSpec;
  prevFocus: string | null;
}

const DEFAULT_LEAVE: Record<string, Dir[]> = {
  row: ["up", "down"],
  grid: ["up", "down"],
  column: ["up", "down"],
  free: ["up", "down", "left", "right"],
};

type FocusListener = (id: string | null, prev: string | null) => void;
type BounceListener = (zoneId: string, dir: Dir) => void;

export class FocusEngine {
  private nodes = new Map<string, NodeSpec>();
  private zones = new Map<string, ZoneRec>();
  private scopes: ScopeRec[] = [];
  private scrollers = new Map<HTMLElement, Scroller>();
  private focusListeners: FocusListener[] = [];
  private bounceListeners: BounceListener[] = [];
  private cur: string | null = null;
  private anchorX: number | null = null;
  private touched = false;
  private lost: { zone: string; index: number } | null = null;
  /** set by resetTouched(): the screen is being replaced, so removed nodes are not a «lost focus» to repair */
  private screenChange = false;
  private pendingEntry: string | null = null;
  private pendingRestore: FocusSnapshot | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** run settle() synchronously instead of on a timer (tests) */
  syncSettle = false;

  // ---- registration --------------------------------------------------------------------------------------------

  registerZone(spec: ZoneSpec): () => void {
    const z = this.zoneRec(spec.id);
    z.spec = spec;
    z.declared = true;
    if (this.pendingRestore && this.pendingRestore.zones[spec.id])
      z.lastId = this.pendingRestore.zones[spec.id];
    return () => {
      z.declared = false;
      this.prune(z);
    };
  }

  registerScope(spec: ScopeSpec): () => void {
    const rec: ScopeRec = { spec, prevFocus: spec.trap ? this.cur : null };
    this.scopes.push(rec);
    if (spec.trap) this.pendingEntry = spec.id;
    this.schedule();
    return () => {
      const i = this.scopes.indexOf(rec);
      if (i >= 0) this.scopes.splice(i, 1);
      if (spec.trap) {
        if (this.pendingEntry === spec.id) this.pendingEntry = null;
        const back = rec.prevFocus;
        const curZone = this.cur ? this.zoneOf(this.cur) : null;
        const curInTrap = curZone !== null && this.zoneScope(curZone) === spec.id;
        if (back && this.isNavigable(back) && (!this.cur || curInTrap)) this.focus(back, { quiet: true });
      }
      this.schedule();
    };
  }

  registerNode(spec: NodeSpec): () => void {
    this.nodes.set(spec.id, spec);
    if (spec.el && this.cur === spec.id) spec.el.setAttribute("data-focus", "1");
    const z = this.zoneRec(spec.zone);
    z.nodes.add(spec.id);
    if (this.lost && this.lost.zone === spec.zone) this.schedule();
    this.schedule();
    return () => {
      // a re-registration under the same id replaced this record: leave it alone
      if (this.nodes.get(spec.id) !== spec) return;
      this.removeNode(spec.id);
    };
  }

  /** refresh handlers/props of a registered node without re-registering */
  updateNode(id: string, patch: Partial<NodeSpec>): void {
    const n = this.nodes.get(id);
    if (n) Object.assign(n, patch);
  }

  registerScroller(s: Scroller): () => void {
    this.scrollers.set(s.el, s);
    return () => {
      if (this.scrollers.get(s.el) === s) this.scrollers.delete(s.el);
    };
  }

  private zoneRec(id: string): ZoneRec {
    let z = this.zones.get(id);
    if (!z) {
      z = { id, spec: { id }, declared: false, nodes: new Set(), lastId: null, order: [] };
      this.zones.set(id, z);
    }
    return z;
  }

  private prune(z: ZoneRec): void {
    if (!z.declared && z.nodes.size === 0) this.zones.delete(z.id);
  }

  private removeNode(id: string): void {
    const n = this.nodes.get(id);
    if (!n) return;
    const z = this.zones.get(n.zone);
    if (this.cur === id) {
      const index = z ? z.order.indexOf(id) : 0;
      if (!this.screenChange) this.lost = { zone: n.zone, index: Math.max(0, index) };
      this.cur = null;
      this.notify(null, id);
    }
    this.nodes.delete(id);
    if (z) {
      z.nodes.delete(id);
      if (z.lastId === id) z.lastId = null;
      this.prune(z);
    }
    this.schedule();
  }

  // ---- queries -------------------------------------------------------------------------------------------------

  get current(): string | null {
    return this.cur;
  }

  has(id: string): boolean {
    return this.nodes.has(id);
  }

  zoneOf(id: string | null): string | null {
    const n = id ? this.nodes.get(id) : null;
    return n ? n.zone : null;
  }

  zoneLast(zoneId: string): string | null {
    const z = this.zones.get(zoneId);
    return z ? z.lastId : null;
  }

  onFocusChange(fn: FocusListener): () => void {
    this.focusListeners.push(fn);
    return () => {
      const i = this.focusListeners.indexOf(fn);
      if (i >= 0) this.focusListeners.splice(i, 1);
    };
  }

  onBounce(fn: BounceListener): () => void {
    this.bounceListeners.push(fn);
    return () => {
      const i = this.bounceListeners.indexOf(fn);
      if (i >= 0) this.bounceListeners.splice(i, 1);
    };
  }

  private notify(id: string | null, prev: string | null): void {
    for (const l of this.focusListeners.slice()) l(id, prev);
  }

  private rectOf(n: NodeSpec): Rect {
    if (n.getRect) return n.getRect();
    if (!n.el) return { left: 0, top: 0, right: 0, bottom: 0 };
    // cards: the poster / thumbnail is the box that matters, not the title lines under it
    const media = n.el.querySelector ? n.el.querySelector(".card-media, .ep-media") : null;
    return toRect((media || n.el).getBoundingClientRect());
  }

  private activeTrap(): string | null {
    for (let i = this.scopes.length - 1; i >= 0; i--)
      if (this.scopes[i].spec.trap) return this.scopes[i].spec.id;
    return null;
  }

  private zoneScope(zoneId: string): string | undefined {
    const z = this.zones.get(zoneId);
    return z ? z.spec.scope : undefined;
  }

  isNavigable(id: string): boolean {
    const n = this.nodes.get(id);
    if (!n) return false;
    const trap = this.activeTrap();
    return trap === null ? !this.isTrapScope(this.zoneScope(n.zone)) : this.zoneScope(n.zone) === trap;
  }

  private isTrapScope(scopeId: string | undefined): boolean {
    if (!scopeId) return false;
    for (const s of this.scopes) if (s.spec.id === scopeId && s.spec.trap) return true;
    return false;
  }

  private navigableIds(): string[] {
    const out: string[] = [];
    this.nodes.forEach((_n, id) => {
      if (this.isNavigable(id)) out.push(id);
    });
    return this.sortDom(out);
  }

  private sortDom(ids: string[]): string[] {
    return ids.slice().sort((a, b) => {
      const ea = this.nodes.get(a)?.el;
      const eb = this.nodes.get(b)?.el;
      if (!ea || !eb || ea === eb) return 0;
      return ea.compareDocumentPosition(eb) & 4 ? -1 : 1; // 4 = DOCUMENT_POSITION_FOLLOWING
    });
  }

  private orderedIds(z: ZoneRec): string[] {
    return this.sortDom(Array.from(z.nodes));
  }

  private candidates(ids: string[]): Candidate[] {
    const out: Candidate[] = [];
    for (const id of ids) {
      const n = this.nodes.get(id);
      if (n) out.push({ id, rect: this.rectOf(n) });
    }
    return out;
  }

  // ---- focus ---------------------------------------------------------------------------------------------------

  /** Focus a node. Returns false when it is unknown or outside the active trap. */
  focus(id: string, opts: { keepAnchor?: boolean; quiet?: boolean; pointer?: boolean } = {}): boolean {
    const n = this.nodes.get(id);
    if (!n || !this.isNavigable(id)) return false;
    if (opts.pointer) this.touched = true;
    if (this.cur === id) return true;
    const prev = this.cur;
    if (prev) {
      const p = this.nodes.get(prev);
      if (p) {
        if (p.el) p.el.removeAttribute("data-focus");
        if (p.onBlur) p.onBlur();
      }
    }
    this.cur = id;
    this.lost = null;
    if (!opts.keepAnchor) this.anchorX = null;
    const z = this.zones.get(n.zone);
    if (z) z.order = this.orderedIds(z);
    if (z && z.spec.memory !== false) z.lastId = id;
    if (n.el) n.el.setAttribute("data-focus", "1");
    // pointer-origin focus never scrolls (the hovered tile is already under the cursor; moving content under a still
    // cursor would chase it): only keys reveal
    if (!opts.quiet && !opts.pointer) this.reveal(n);
    if (n.onFocus) n.onFocus();
    this.notify(id, prev);
    return true;
  }

  /** Focus a zone: its remembered node, else the node nearest to the current one, else the first. */
  focusZone(zoneId: string): boolean {
    const z = this.zones.get(zoneId);
    if (!z) return false;
    const ids = this.orderedIds(z).filter((id) => this.isNavigable(id));
    if (ids.length === 0) return false;
    if (z.lastId && ids.indexOf(z.lastId) >= 0) return this.focus(z.lastId);
    const curNode = this.cur ? this.nodes.get(this.cur) : null;
    const pick = curNode ? pickNearest(this.rectOf(curNode), this.candidates(ids)) : null;
    return this.focus(pick || ids[0]);
  }

  /** an explicit target (nav / onEdge) is a deliberate jump: the anchor x is dropped, the next Up/Down starts at the landing node */
  private go(t: NavTarget | (() => NavTarget)): boolean {
    const target = typeof t === "function" ? t() : t;
    if (!target) return false;
    if (typeof target === "string") return this.focus(target);
    return this.focusZone(target.zone);
  }

  private reveal(n: NodeSpec): void {
    if (!n.el) return;
    let p: HTMLElement | null = n.el.parentElement;
    while (p) {
      const s = this.scrollers.get(p);
      if (s) {
        let target: HTMLElement = n.el;
        if (s.axis === "y" && n.revealEl) target = n.revealEl() || n.el;
        s.reveal(target);
      }
      p = p.parentElement;
    }
  }

  /** wheel over `el`: scroll the nearest scroller of that axis */
  wheel(el: Element | null, deltaY: number): boolean {
    let p: Element | null = el;
    while (p) {
      const s = this.scrollers.get(p as HTMLElement);
      if (s) {
        s.by(deltaY > 0 ? 1 : -1);
        return true;
      }
      p = p.parentElement;
    }
    return false;
  }

  // ---- keys ----------------------------------------------------------------------------------------------------

  /** Returns true when the key was consumed (arrows and Enter always are once something is focusable). */
  handleKey(key: NavKey, repeat = false): boolean {
    this.touched = true;
    if (!this.cur || !this.nodes.has(this.cur)) {
      this.settle();
      return this.cur !== null;
    }
    const n = this.nodes.get(this.cur) as NodeSpec;
    if (n.onKey && n.onKey(key)) return true;
    if (key === "enter") {
      if (!repeat && n.onEnter) n.onEnter();
      return true;
    }
    this.move(key);
    return true;
  }

  move(dir: Dir): boolean {
    const id = this.cur;
    const n = id ? this.nodes.get(id) : undefined;
    if (!id || !n) return false;
    const vertical = dir === "up" || dir === "down";
    const rect = this.rectOf(n);
    if (!vertical) this.anchorX = null;
    else if (this.anchorX === null) this.anchorX = cx(rect);
    const anchor = this.anchorX === null ? cx(rect) : this.anchorX;
    const keepAnchor = vertical;

    // 1. explicit neighbour
    const explicit = n.nav && n.nav[dir];
    if (explicit !== undefined && this.go(explicit)) return true;

    // 2. inside the zone
    const z = this.zones.get(n.zone) as ZoneRec;
    const mates = this.orderedIds(z).filter((x) => x !== id && this.isNavigable(x));
    const inZone = pickDirectional(rect, this.candidates(mates), dir, anchor);
    if (inZone) return this.focus(inZone, { keepAnchor });

    // 3. zone edge hook
    if (z.spec.onEdge && this.go(z.spec.onEdge(dir, id))) return true;

    // 4. leave the zone
    const leave = z.spec.leave === undefined ? DEFAULT_LEAVE[z.spec.kind || "free"] : z.spec.leave;
    const mayLeave = leave === "all" || (leave !== "none" && leave.indexOf(dir) >= 0);
    if (mayLeave) {
      const others = this.navigableIds().filter((x) => this.nodes.get(x)?.zone !== n.zone);
      let pick = pickDirectional(rect, this.candidates(others), dir, anchor, true);
      if (pick) {
        const tz = this.zones.get(this.nodes.get(pick)?.zone || "");
        if (
          tz &&
          tz.spec.memory !== false &&
          !this.isPeer(z, tz) &&
          tz.lastId &&
          this.isNavigable(tz.lastId)
        ) {
          pick = tz.lastId;
        }
        return this.focus(pick, { keepAnchor });
      }
    }

    // 5. nothing there: feedback
    for (const l of this.bounceListeners.slice()) l(n.zone, dir);
    return false;
  }

  private isPeer(a: ZoneRec, b: ZoneRec): boolean {
    return a.spec.group !== undefined && a.spec.group === b.spec.group;
  }

  // ---- initial focus / never lost -------------------------------------------------------------------------------

  /** a new screen: autoFocus nodes may take focus again until the user touches something */
  resetTouched(): void {
    this.touched = false;
    this.screenChange = true;
    this.lost = null;
    this.schedule();
  }

  snapshot(): FocusSnapshot {
    const zones: Record<string, string> = {};
    this.zones.forEach((z, id) => {
      if (z.lastId) zones[id] = z.lastId;
    });
    return { current: this.cur, anchorX: this.anchorX, zones };
  }

  /** Re-apply a snapshot once the screen has mounted again (focus + zone memory). */
  restore(snap: FocusSnapshot | null): void {
    this.pendingRestore = snap;
    if (snap) {
      this.zones.forEach((z, id) => {
        if (snap.zones[id]) z.lastId = snap.zones[id];
      });
      if (snap.anchorX !== null) this.anchorX = snap.anchorX;
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.syncSettle) {
      this.settle();
      return;
    }
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.settle();
    }, 0);
  }

  /** Decide focus after registrations changed: trap entry, autofocus, restore, loss fallback, first node. */
  settle(): void {
    this.screenChange = false;
    const ids = this.navigableIds();
    const nodes = ids;
    if (this.cur && !this.isNavigable(this.cur)) {
      const p = this.cur;
      this.cur = null;
      const n = this.nodes.get(p);
      if (n && n.el) n.el.removeAttribute("data-focus");
      this.notify(null, p);
    }
    // a trap scope was just mounted: enter it
    if (this.pendingEntry) {
      const scopeId = this.pendingEntry;
      const inScope = nodes.filter((id) => this.zoneScope(this.nodes.get(id)?.zone || "") === scopeId);
      if (inScope.length > 0) {
        this.pendingEntry = null;
        const rec = this.scopes.filter((s) => s.spec.id === scopeId)[0];
        const auto = inScope.filter((id) => this.nodes.get(id)?.autoFocus)[0];
        const init =
          rec && rec.spec.initial && inScope.indexOf(rec.spec.initial) >= 0 ? rec.spec.initial : null;
        this.focus(auto || init || inScope[0]);
        return;
      }
    }
    if (ids.length === 0) return;
    const autoIds = ids.filter((id) => this.nodes.get(id)?.autoFocus);
    const snap = this.pendingRestore;
    if (snap && snap.current && !this.touched && ids.indexOf(snap.current) >= 0) {
      this.pendingRestore = null;
      // zone memory first (an autoFocus node may have overwritten it meanwhile), then the focus itself
      this.zones.forEach((z, id) => {
        if (snap.zones[id] && z.nodes.has(snap.zones[id])) z.lastId = snap.zones[id];
      });
      this.focus(snap.current, { keepAnchor: true });
      return;
    }
    if (this.cur && this.nodes.has(this.cur)) {
      // never steal from a user who has moved; before that, a late autoFocus node wins
      if (!this.touched && autoIds.length > 0 && autoIds.indexOf(this.cur) < 0)
        this.focus(autoIds[0], { quiet: false });
      return;
    }
    if (this.lost) {
      const lz = this.zones.get(this.lost.zone);
      if (lz) {
        const zids = this.orderedIds(lz).filter((id) => this.isNavigable(id));
        if (zids.length > 0) {
          const i = Math.min(this.lost.index, zids.length - 1);
          this.lost = null;
          this.focus(zids[i]);
          return;
        }
      }
      this.lost = null;
    }
    if (autoIds.length > 0) {
      this.focus(autoIds[0]);
      return;
    }
    this.focus(ids[0]);
  }
}

export const engine = new FocusEngine();
