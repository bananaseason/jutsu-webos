// Screen registry (props = what nav.push passes).
import type { ComponentType } from "preact";
import type { ScreenName, ScreenProps } from "../nav";
import { Player } from "../player/Player";
import { Anime } from "./Anime";
import { Catalog } from "./Catalog";
import { Home } from "./Home";
import { Login } from "./Login";
import { Search } from "./Search";
import { Settings } from "./Settings";

export const screens: Record<ScreenName, ComponentType<ScreenProps>> = {
  login: Login as ComponentType<ScreenProps>,
  settings: Settings as ComponentType<ScreenProps>,
  home: Home as ComponentType<ScreenProps>,
  search: Search as ComponentType<ScreenProps>,
  catalog: Catalog as ComponentType<ScreenProps>,
  anime: Anime as ComponentType<ScreenProps>,
  player: Player as unknown as ComponentType<ScreenProps>,
};
