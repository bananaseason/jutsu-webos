// Screen registry for the router/sign-in tests: the real sign-in and settings screens, placeholders for the rest, so
// those tests do not depend on what Home / Search / Catalog / Anime / Player load or bind.
import type { ComponentType } from "preact";
import { h } from "preact";
import type { ScreenName, ScreenProps } from "../../app/src/nav";
import { Login } from "../../app/src/screens/Login";
import { Placeholder } from "../../app/src/screens/Placeholder";
import { Settings } from "../../app/src/screens/Settings";

function placeholder(name: string): ComponentType<ScreenProps> {
  return (p) => h(Placeholder, { ...p, name });
}

export const screens: Record<ScreenName, ComponentType<ScreenProps>> = {
  login: Login as ComponentType<ScreenProps>,
  settings: Settings as ComponentType<ScreenProps>,
  home: placeholder("home"),
  search: placeholder("search"),
  catalog: placeholder("catalog"),
  anime: placeholder("anime"),
  player: placeholder("player"),
};
