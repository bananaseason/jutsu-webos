import { render } from "preact";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/screens.css";
import { App, startScreen } from "./app";
import { nav } from "./nav";
import type { ScreenName } from "./nav";
import { bringToFront, queryFlag } from "./platform/env";
import { initBridge } from "./platform/bridge";
import { installKeys } from "./platform/keys";
import { installPointer } from "./platform/pointer";
import { applyIntent, coldStartIntent } from "./platform/launch";
import { storage } from "./platform/storage";

function applySettings(reduce: boolean): void {
  document.documentElement.classList.toggle("reduce-motion", reduce);
}

initBridge();
applySettings(storage.getSettings().reduceMotion);
storage.subscribeSettings((s) => applySettings(s.reduceMotion));
installKeys();
// appinfo.json has handlesRelaunch: true, so webOS does not bring a running app to the front by itself when it is
// launched again (from the home screen, Home Assistant): the app must activate itself, else it stays hidden (seen on
// the TV, 2026-11-30: «the app does not open any more» after it had been minimized).
document.addEventListener("webOSRelaunch", bringToFront);
installPointer();
if (__DEV__ && queryFlag("anon")) storage.setAnon(true); // dev: skip the sign-in screen
const devScreen = __DEV__ ? /[?&]screen=(\w+)/.exec(window.location.search) : null;
nav.reset(devScreen ? (devScreen[1] as ScreenName) : startScreen());
const launchIntent = coldStartIntent(); // e.g. Home Assistant starting an episode
if (launchIntent) applyIntent(launchIntent);
render(<App />, document.getElementById("root") as HTMLElement);
