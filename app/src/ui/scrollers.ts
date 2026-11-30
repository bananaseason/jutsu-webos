// DOM helpers shared by Row, Grid and Page.
export function offsetWithin(el: HTMLElement, ancestor: HTMLElement): { left: number; top: number } {
  let left = 0;
  let top = 0;
  let p: HTMLElement | null = el;
  while (p && p !== ancestor) {
    left += p.offsetLeft;
    top += p.offsetTop;
    p = p.offsetParent as HTMLElement | null;
  }
  return { left, top };
}

export function px(v: string | null): number {
  const n = parseFloat(v || "0");
  return isNaN(n) ? 0 : n;
}

export function setTranslate(el: HTMLElement, x: number, y: number): void {
  el.style.transform = "translate3d(" + -x + "px," + -y + "px,0)";
}

/** ratio of the real window to the 1920×1080 design */
export function uiScale(): number {
  return (typeof window !== "undefined" ? window.innerWidth : 1920) / 1920;
}
