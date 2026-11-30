import { render } from "preact";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/screens.css";
import { App, startScreen } from "./app";
import { nav } from "./nav";
import type { ScreenName } from "./nav";
import { queryFlag } from "./platform/env";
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
installPointer();
if (__DEV__ && queryFlag("anon")) storage.setAnon(true); // dev: skip the sign-in screen
const devScreen = __DEV__ ? /[?&]screen=(\w+)/.exec(window.location.search) : null;
nav.reset(devScreen ? (devScreen[1] as ScreenName) : startScreen());
const launchIntent = coldStartIntent(); // e.g. Home Assistant starting an episode
if (launchIntent) applyIntent(launchIntent);
render(<App />, document.getElementById("root") as HTMLElement);
