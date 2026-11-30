import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { FocusZone, Focusable } from "../focus";
import { t } from "../i18n/ru";
import { nav } from "../nav";
import { storage } from "../platform/storage";
import type { Quality, VideoMode } from "../platform/storage";
import type { DialogProps } from "../ui/Dialog";
import { openDialog } from "../ui/overlay";
import { maskLogin } from "../ui/format";
import { useSettings } from "../ui/hooks";
import { Page } from "../ui/Page";

function cycle<T>(list: T[], cur: T, dir: number): T {
  const i = list.indexOf(cur);
  return list[(i + dir + list.length) % list.length];
}

interface RowProps {
  id: string;
  label: string;
  value: ComponentChildren;
  /** Left/Right (dir -1/+1) and OK (+1) */
  onChange?: (dir: number) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  plain?: boolean;
}

/** One settings row: label left, value right with ‹ › arrows while focused. */
function SettingRow(p: RowProps) {
  return (
    <Focusable
      id={p.id}
      class={"setting-row" + (p.plain ? " is-plain" : "")}
      role="button"
      autoFocus={p.autoFocus}
      onKey={(k) => {
        if (!p.onChange) return false;
        if (k === "left") p.onChange(-1);
        else if (k === "right") p.onChange(1);
        else return false;
        return true;
      }}
      onEnter={() => (p.onEnter ? p.onEnter() : p.onChange && p.onChange(1))}
    >
      <span class="setting-label">{p.label}</span>
      <span class="setting-value">
        {p.onChange ? <span class="setting-arrow">‹</span> : null}
        <span class="setting-text">{p.value}</span>
        {p.onChange ? <span class="setting-arrow">›</span> : null}
      </span>
    </Focusable>
  );
}

const QUALITIES: Quality[] = ["auto", 1080, 720, 480, 360];
const MODES: VideoMode[] = ["auto", "direct", "proxy"];

export function Settings() {
  const [s, set] = useSettings();
  const closeDialog = useRef<(() => void) | null>(null);
  // dialogs live in the app-level layer (above the top bar); one open at a time, gone with the screen
  const show = (props: DialogProps) => {
    if (closeDialog.current) closeDialog.current();
    closeDialog.current = openDialog(props);
  };
  const hide = () => {
    if (closeDialog.current) closeDialog.current();
    closeDialog.current = null;
  };
  useEffect(() => hide, []);
  const askLogout = () =>
    show({
      title: t("settings.logout_title"),
      text: t("settings.logout_confirm"),
      initial: "no",
      onClose: hide,
      actions: [
        {
          id: "switch",
          label: t("settings.switch_account"),
          onSelect: () => {
            hide();
            nav.push("login", {});
          },
        },
        {
          id: "yes",
          label: t("settings.logout"),
          onSelect: () => {
            hide();
            storage.clearAll();
            nav.reset("login");
          },
        },
        { id: "no", label: t("common.cancel"), onSelect: hide },
      ],
    });
  const showAbout = () =>
    show({
      title: t("settings.about"),
      text: t("settings.version", { v: __APP_VERSION__ }) + ". " + t("settings.about_text"),
      onClose: hide,
      actions: [{ id: "ok", label: t("common.ok"), onSelect: hide }],
    });
  const session = storage.getSession();
  const signedIn = !!(session && session.login);
  const onOff = (v: boolean) => t(v ? "common.on" : "common.off");

  return (
    <div class="settings">
      <h1 class="title">{t("settings.title")}</h1>
      <p class="settings-credit">{t("settings.credit")}</p>
      <Page class="settings-page" inset={16}>
        <FocusZone id="settings" kind="column">
          <div class="settings-list">
            <SettingRow
              id="s-account"
              label={t("settings.account")}
              autoFocus
              plain
              value={
                <span class="setting-account">
                  <span class="setting-account-name">
                    {signedIn ? maskLogin(session && session.login) : t("settings.anonymous")}
                  </span>
                  <span class="pill">{signedIn ? t("settings.logout") : t("settings.login")}</span>
                </span>
              }
              onEnter={() => (signedIn ? askLogout() : nav.push("login", {}))}
            />
            <SettingRow
              id="s-keyboard"
              label={t("settings.keyboard")}
              value={t(s.keyboard === "own" ? "settings.keyboard.own" : "settings.keyboard.system")}
              onChange={() => set({ keyboard: storage.getSettings().keyboard === "own" ? "system" : "own" })}
            />
            <SettingRow
              id="s-quality"
              label={t("settings.quality")}
              value={
                s.quality === "auto"
                  ? t("settings.quality.best")
                  : t("settings.quality.value", { n: s.quality })
              }
              onChange={(d) => set({ quality: cycle(QUALITIES, storage.getSettings().quality, d) })}
            />
            <SettingRow
              id="s-videomode"
              label={t("settings.video_mode")}
              value={t(("settings.video_mode." + s.videoMode) as "settings.video_mode.auto")}
              onChange={(d) => set({ videoMode: cycle(MODES, storage.getSettings().videoMode, d) })}
            />
            <SettingRow
              id="s-autoplay"
              label={t("settings.autoplay")}
              value={onOff(s.autoplay)}
              onChange={() => set({ autoplay: !storage.getSettings().autoplay })}
            />
            <SettingRow
              id="s-skipop"
              label={t("settings.skip_opening")}
              value={onOff(s.skipOpening)}
              onChange={() => set({ skipOpening: !storage.getSettings().skipOpening })}
            />
            <SettingRow
              id="s-skipend"
              label={t("settings.skip_ending")}
              value={onOff(s.skipEnding)}
              onChange={() => set({ skipEnding: !storage.getSettings().skipEnding })}
            />
            <SettingRow
              id="s-motion"
              label={t("settings.reduce_motion")}
              value={onOff(s.reduceMotion)}
              onChange={() => set({ reduceMotion: !storage.getSettings().reduceMotion })}
            />
            <SettingRow
              id="s-about"
              label={t("settings.about")}
              plain
              value={t("settings.version", { v: __APP_VERSION__ })}
              onEnter={() => showAbout()}
            />
          </div>
        </FocusZone>
      </Page>
    </div>
  );
}
