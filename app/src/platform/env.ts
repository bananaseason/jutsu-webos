// Runtime environment: TV (webOS) or desktop dev browser.

export const isWebOS: boolean =
  typeof window !== "undefined" && typeof window.PalmServiceBridge !== "undefined";

export const isDev: boolean = typeof __DEV__ !== "undefined" && __DEV__;

/** "4.4.3" when the platform exposes it, otherwise undefined. */
export function webOSVersion(): string | undefined {
  try {
    const sys = window.webOSSystem;
    if (sys && (sys.platformVersion || sys.version)) return String(sys.platformVersion || sys.version);
    const m = /Web0S[\s\S]*?Chrome\/(\d+)/.exec(navigator.userAgent);
    return m ? "chrome-" + m[1] : undefined;
  } catch {
    return undefined;
  }
}

/** Leave the app. On webOS 4 only PalmSystem.platformBack() is native (a bare window.close() brought an HDMI input to
 * the front on the real TV); then webOS.platformBack from the helper library; window.close() is the desktop fallback. */
export function exitApp(): void {
  try {
    const ps = (window as unknown as { PalmSystem?: { platformBack?: () => void } }).PalmSystem;
    if (ps && typeof ps.platformBack === "function") {
      ps.platformBack();
      return;
    }
  } catch {
    /* fall through */
  }
  try {
    if (window.webOS && typeof window.webOS.platformBack === "function") {
      window.webOS.platformBack();
      return;
    }
  } catch {
    /* fall through */
  }
  window.close();
}

export function queryFlag(name: string): boolean {
  try {
    return new RegExp("[?&]" + name + "=(1|true)").test(window.location.search);
  } catch {
    return false;
  }
}

/** Bring the app window to the front (webOS: PalmSystem.activate, webOSSystem.activate on newer TVs). */
export function bringToFront(): void {
  const w = window as unknown as {
    PalmSystem?: { activate?: () => void };
    webOSSystem?: { activate?: () => void };
  };
  try {
    if (w.webOSSystem && w.webOSSystem.activate) w.webOSSystem.activate();
    else if (w.PalmSystem && w.PalmSystem.activate) w.PalmSystem.activate();
  } catch {
    /* not on a TV */
  }
}
