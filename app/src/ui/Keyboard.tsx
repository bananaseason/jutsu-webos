import { useRef, useState } from "preact/hooks";
import { Focusable, FocusZone } from "../focus";
import type { NavTarget } from "../focus";
import type { Dir } from "../focus";
import { t } from "../i18n/ru";
import { onKey } from "../platform/keys";
import { useEffect } from "preact/hooks";
import { engine } from "../focus";
import { contextHints } from "./overlay";
import { Icon } from "./Icon";
import { layoutRows } from "./keyboard-layout";
import type { Lang } from "./keyboard-layout";

// the last layout per keyboard: search starts in Russian, sign-in in Latin (logins and passwords are mostly Latin)
const rememberedLang: { [variant: string]: Lang } = { search: "ru", signin: "en" };

export interface KeyboardProps {
  /** prefix of key ids: `${idPrefix}-${row}-${col}` (default "kbd") */
  idPrefix?: string;
  /** focus zone id (default "kbd") */
  zone?: string;
  variant: "signin" | "search";
  onChar: (c: string) => void;
  onBackspace: () => void;
  onClear?: () => void;
  onSubmit: () => void;
  submitLabel: string;
  /** show the mic key (pass voice.available()) */
  mic?: boolean;
  onMic?: () => void;
  /** zone edge hook: where Left/Up/Right/Down lead out of the keyboard (return a node id or {zone}) */
  onEdge?: (dir: Dir, fromId: string) => NavTarget;
  /** colour-key shortcuts: red = clear, green = submit, yellow = backspace, blue = RU/EN (default on) */
  colorKeys?: boolean;
}

/** On-screen keyboard: RU/EN, digits and symbols, space, backspace, mic and submit keys. */
export function Keyboard(props: KeyboardProps) {
  const [lang, setLang] = useState<Lang>(rememberedLang[props.variant]);
  const [shift, setShift] = useState(false);
  const prefix = props.idPrefix || "kbd";
  const latest = useRef(props);
  latest.current = props;

  const switchLang = () => {
    const next: Lang = lang === "ru" ? "en" : "ru";
    rememberedLang[props.variant] = next;
    setLang(next);
    setShift(false);
  };

  useEffect(() => {
    if (props.colorKeys === false) return undefined;
    return onKey((k) => {
      const p = latest.current;
      if (k.key === "red" && p.onClear) p.onClear();
      else if (k.key === "green") p.onSubmit();
      else if (k.key === "yellow") p.onBackspace();
      else if (k.key === "blue") switchLang();
      else return false;
      return true;
    });
  });

  // while a key of this keyboard has focus the hint bar shows what the colour keys do here
  const zoneId = props.zone || "kbd";
  const hintsOn = props.colorKeys !== false;
  const submitLabel = props.submitLabel;
  const canClear = !!props.onClear;
  useEffect(() => {
    if (!hintsOn) return undefined;
    const publish = (id: string | null) => {
      if (id && engine.zoneOf(id) === zoneId) {
        const list = [];
        if (canClear) list.push({ color: "red" as const, label: t("hint.kbd.clear") });
        list.push({ color: "green" as const, label: submitLabel });
        list.push({ color: "yellow" as const, label: t("hint.kbd.backspace") });
        list.push({ color: "blue" as const, label: t("hint.kbd.lang") });
        contextHints.set(list);
      } else if (contextHints.get()) contextHints.set(null);
    };
    publish(engine.current);
    return engine.onFocusChange((id) => publish(id));
  }, [zoneId, hintsOn, submitLabel, canClear]);
  useEffect(
    () => () => {
      if (contextHints.get()) contextHints.set(null);
    },
    [],
  );

  const rows = layoutRows({
    lang,
    shift,
    variant: props.variant,
    mic: !!props.mic,
    submitLabel: props.submitLabel,
    spaceLabel: t("kbd.space"),
    langLabel: t("kbd.lang"),
  });

  return (
    <FocusZone id={props.zone || "kbd"} kind="free" memory leave="all" onEdge={props.onEdge}>
      <div class="kbd">
        {rows.map((row, r) => (
          <div class="kbd-row" key={r}>
            {row.map((k, c) => {
              const press = () => {
                if (k.action === "backspace") props.onBackspace();
                else if (k.action === "lang") switchLang();
                else if (k.action === "shift") setShift((v) => !v);
                else if (k.action === "mic") {
                  if (props.onMic) props.onMic();
                } else if (k.action === "submit") props.onSubmit();
                else if (k.value) {
                  props.onChar(k.value);
                  if (shift) setShift(false);
                }
              };
              return (
                <Focusable
                  key={r + "-" + c}
                  id={prefix + "-" + r + "-" + c}
                  class={
                    "kbd-key" +
                    (k.action === "submit" ? " kbd-submit" : "") +
                    (k.action === "shift" && shift ? " is-on" : "") +
                    (k.action ? " kbd-fn" : "")
                  }
                  style={{ width: (k.w * 80 - 8) / 16 + "rem" }}
                  role="button"
                  onEnter={press}
                >
                  {k.action === "mic" ? (
                    <Icon name="mic" size={40} />
                  ) : k.action === "backspace" ? (
                    <Icon name="backspace" size={40} />
                  ) : (
                    k.label
                  )}
                </Focusable>
              );
            })}
          </div>
        ))}
      </div>
    </FocusZone>
  );
}
