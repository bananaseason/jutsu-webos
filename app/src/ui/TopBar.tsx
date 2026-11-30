import { useEffect, useState } from "preact/hooks";
import { FocusZone } from "../focus";
import { t } from "../i18n/ru";
import type { StringKey } from "../i18n/ru";
import { nav } from "../nav";
import type { ScreenName } from "../nav";
import { storage } from "../platform/storage";
import { Chip } from "./Button";
import { Focusable } from "../focus";
import { Icon } from "./Icon";
import { maskLogin } from "./format";
import { contextHints } from "./overlay";
import type { Hint } from "./overlay";

const TABS: Array<{ name: ScreenName; label: StringKey }> = [
  { name: "home", label: "nav.home" },
  { name: "search", label: "nav.search" },
  { name: "catalog", label: "nav.catalogue" },
  { name: "settings", label: "nav.settings" },
];

/** Top bar of the main screens: tabs left, account right; in pointer mode the «‹ Назад» button on non-home screens. */
export function TopBar(props: { current: ScreenName }) {
  const s = storage.getSession();
  return (
    <header class="topbar">
      <FocusZone id="topbar" kind="row" leave={["down", "up"]}>
        <nav class="topbar-tabs">
          {TABS.map((tab) => (
            <Chip
              key={tab.name}
              id={"tab-" + tab.name}
              selected={tab.name === props.current}
              onEnter={() => nav.tab(tab.name)}
            >
              {t(tab.label)}
            </Chip>
          ))}
        </nav>
      </FocusZone>
      {props.current !== "home" ? (
        <Focusable id="pointer-back" class="pointer-back" role="button" onEnter={() => nav.back()}>
          <Icon name="back" size={40} />
          <span>{t("nav.back")}</span>
        </Focusable>
      ) : null}
      <div class="topbar-account">{s && s.login ? maskLogin(s.login) : ""}</div>
    </header>
  );
}

/** Colour-key legend at the bottom; fades in, out after 6 s (CSS animation, opacity only). While a widget publishes
 * its own colour keys (the on-screen keyboard), those are shown instead (the animation restarts). `onlyContext`:
 * render nothing otherwise (sign-in has no screen legend). */
export function HintBar(props: { onlyContext?: boolean }) {
  const [ctx, setCtx] = useState<Hint[] | null>(contextHints.get());
  useEffect(() => {
    setCtx(contextHints.get());
    return contextHints.subscribe(() => setCtx(contextHints.get()));
  }, []);
  const list: Hint[] | null =
    ctx ||
    (props.onlyContext
      ? null
      : [
          { color: "red", label: t("hint.red") },
          { color: "green", label: t("hint.green") },
          { color: "yellow", label: t("hint.yellow") },
          { color: "blue", label: t("hint.blue") },
        ]);
  if (!list) return null;
  return (
    <div
      class="hintbar"
      aria-hidden="true"
      key={ctx ? "ctx:" + list.map((h) => h.label).join("|") : "screen"}
    >
      {list.map((h) => (
        <span class={"hint hint-" + h.color} key={h.color}>
          {h.label}
        </span>
      ))}
    </div>
  );
}
