import { useState } from "preact/hooks";
import type { FilterOption } from "../../../shared/types";
import { FocusScope, FocusZone, Focusable } from "../focus";
import { t } from "../i18n/ru";
import { Button } from "../ui/Button";
import { useBack } from "../ui/hooks";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { uiScale } from "../ui/scrollers";
import { toggleKey } from "./catalog-model";

export interface FilterPopupProps {
  title: string;
  options: FilterOption[];
  selected: string[];
  /** multi: OK toggles, «Готово» applies; single: OK applies and closes */
  multi: boolean;
  onApply: (keys: string[]) => void;
  onClose: () => void;
  /** left edge (px) of the chip the popup hangs under */
  left?: number;
}

const VISIBLE_ROWS = 7;
/** hanging under a chip there are 5 rows in view: the popup ends above the hint bar band */
const ANCHORED_ROWS = 5;

/** List popup of the catalogue chips: a focus trap, rows of 80 px with a check glyph, scrolls past 7 rows. */
export function FilterPopup(props: FilterPopupProps) {
  const [draft, setDraft] = useState<string[]>(props.selected);
  useBack(() => {
    props.onClose();
    return true;
  });
  const firstSelected = props.options.filter((o) => props.selected.indexOf(o.key) >= 0)[0];
  const initialKey = (firstSelected || props.options[0] || { key: "" }).key;
  // anchored under its chip, kept inside the screen
  const width = 44 * 16 * uiScale();
  const maxLeft = (typeof window !== "undefined" ? window.innerWidth : 1920) - width - 4 * 16 * uiScale();
  const style =
    props.left === undefined
      ? undefined
      : "padding-left:" + Math.max(0, Math.min(props.left, maxLeft)) + "px";
  const rows = Math.min(
    props.left === undefined ? VISIBLE_ROWS : ANCHORED_ROWS,
    Math.max(1, props.options.length),
  );

  return (
    <FocusScope trap initial={"fp-" + initialKey}>
      <div class={"dialog-backdrop" + (style ? " filter-anchored" : "")} style={style}>
        <div class="dialog filter-popup" role="dialog" aria-label={props.title}>
          <h2 class="dialog-title">{props.title}</h2>
          <FocusZone id="filter-popup" kind="column" leave={["up", "down"]}>
            <div class="fp-list" style={{ height: rows * 5 + 2 + "rem" }}>
              <Page inset={8} class="fp-page">
                <div class="fp-rows">
                  {props.options.map((o) => {
                    const on = draft.indexOf(o.key) >= 0;
                    return (
                      <Focusable
                        key={o.key}
                        id={"fp-" + o.key}
                        class="fp-row"
                        role="button"
                        autoFocus={o.key === initialKey}
                        onEnter={() => {
                          if (props.multi) setDraft(toggleKey(draft, o.key));
                          else {
                            props.onApply([o.key]);
                            props.onClose();
                          }
                        }}
                      >
                        <span class={"checkbox-box fp-box" + (on ? " is-checked" : "")}>
                          {on ? <Icon name="check" size={32} /> : null}
                        </span>
                        <span class="fp-label">{o.label}</span>
                      </Focusable>
                    );
                  })}
                </div>
              </Page>
            </div>
            {props.multi ? (
              <div class="fp-actions">
                <Button
                  id="fp-done"
                  primary
                  block
                  onEnter={() => {
                    props.onApply(draft);
                    props.onClose();
                  }}
                >
                  {t("kbd.done")}
                </Button>
              </div>
            ) : null}
          </FocusZone>
        </div>
      </div>
    </FocusScope>
  );
}
