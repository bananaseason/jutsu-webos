// Deep links: what to open when the app is launched with parameters (webOS `launchParams` on a cold start, the
// `webOSRelaunch` event's detail when it is already running). Home Assistant's LG webOS integration sends them with
// `webostv.command` → `system.launcher/launch` {id: APP_ID, params: {...}} (docs/INTEGRATION.md).
//
// Accepted shapes (flat, or under a `jutsu` key):
//   {"action": "play",  "path": "horimiya/season-2/episode-8.html", "slug"?: "horimiya", "title"?: "Хоримия",
//    "fromStart"?: true}   (fromStart: begin at 0:00 instead of the site's saved position; since 0.3.1)
//   {"action": "anime", "slug": "horimiya"}
//   {"action": "home"}
// Anything else is ignored (the app just comes to the front).
import { nav } from "../nav";
import { storage } from "./storage";

export type LaunchIntent =
  | { action: "play"; path: string; slug?: string; title?: string; fromStart?: boolean }
  | { action: "anime"; slug: string }
  | { action: "home" };

const RE_PATH = /^[a-z0-9-]+\/(?:season-\d+\/)?(?:episode|film)-\d+\.html$/;
const RE_SLUG = /^[a-z0-9-]+$/;

function str(x: unknown): string | undefined {
  return typeof x === "string" && x.length > 0 && x.length < 300 ? x : undefined;
}

/** Validates launch parameters (an object or its JSON string); null when they ask for nothing we know. */
export function parseLaunch(raw: unknown): LaunchIntent | null {
  let p: unknown = raw;
  if (typeof p === "string") {
    try {
      p = JSON.parse(p);
    } catch {
      return null;
    }
  }
  if (!p || typeof p !== "object") return null;
  const outer = p as Record<string, unknown>;
  const o = (outer.jutsu && typeof outer.jutsu === "object" ? outer.jutsu : outer) as Record<string, unknown>;
  const action = str(o.action);
  if (action === "play") {
    const path = str(o.path);
    if (!path) return null;
    const clean = path.replace(/^https?:\/\/(?:www\.)?jut\.su\//, "").replace(/^\//, "");
    if (!RE_PATH.test(clean)) return null;
    const slug = str(o.slug) || clean.split("/")[0];
    if (!RE_SLUG.test(slug)) return null;
    const title = str(o.title);
    const intent: LaunchIntent = { action: "play", path: clean, slug };
    if (title) intent.title = title;
    if (o.fromStart === true || o.fromStart === "true" || o.from_start === true) intent.fromStart = true;
    return intent;
  }
  if (action === "anime") {
    const slug = str(o.slug);
    return slug && RE_SLUG.test(slug) ? { action: "anime", slug } : null;
  }
  if (action === "home") return { action: "home" };
  return null;
}

let pending: LaunchIntent | null = null;

/** Opens what the intent asks for; a play intent without a signed-in account waits for the sign-in. */
export function applyIntent(intent: LaunchIntent): void {
  if (intent.action === "play" && !storage.isSignedIn()) {
    pending = intent;
    nav.reset("login");
    return;
  }
  nav.reset("home");
  if (intent.action === "play")
    nav.push("player", {
      path: intent.path,
      slug: intent.slug,
      title: intent.title,
      fromStart: intent.fromStart,
    });
  else if (intent.action === "anime") nav.push("anime", { slug: intent.slug });
}

/** After a successful sign-in: run a play intent that was waiting for it, else go home. */
export function afterSignIn(): void {
  const p = pending;
  pending = null;
  if (p) applyIntent(p);
  else nav.reset("home");
}

/** webOS cold-start parameters (a JSON string on window.PalmSystem). */
export function coldStartIntent(): LaunchIntent | null {
  const ps = (window as unknown as { PalmSystem?: { launchParams?: string } }).PalmSystem;
  return ps && ps.launchParams ? parseLaunch(ps.launchParams) : null;
}
