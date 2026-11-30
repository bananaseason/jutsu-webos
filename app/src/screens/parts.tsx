// Small pieces shared by the WP-B screens (Home, Search, Catalog, Anime).
import { FocusZone, Focusable } from "../focus";
import { t } from "../i18n/ru";
import { nav } from "../nav";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/Icon";
import "../styles/screens-cards.css";

/** inline `background-image` for a poster / thumb URL */
export function bgImage(url: string | undefined): string | undefined {
  return url ? "background-image:url(" + JSON.stringify(url) + ")" : undefined;
}

/** The line under a poster in grids: the year (the site's «N сезона, M серий» does not fit under a 200 px tile). */
export function cardYear(c: { year?: number }): string | undefined {
  return c.year ? String(c.year) : undefined;
}

/** The element of a row/section by a marker class: a Focusable's `revealEl` for vertical page scrolling. */
export function revealByClass(cls: string): () => HTMLElement | null {
  return () => document.querySelector("." + cls) as HTMLElement | null;
}

export interface EmptyNoteProps {
  /** zone/ids prefix */
  id: string;
  icon?: IconName;
  title: string;
  text?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** directions that may leave the action (so the note never traps focus) */
  leave?: Array<"up" | "down" | "left" | "right">;
  class?: string;
}

/** Quiet "nothing here" block with an optional action; unlike ErrorState it never traps focus. */
export function EmptyNote(props: EmptyNoteProps) {
  return (
    <div class={"empty-note" + (props.class ? " " + props.class : "")}>
      <Icon name={props.icon || "search"} size={96} class="empty-note-icon" />
      <h2 class="empty-note-title">{props.title}</h2>
      {props.text ? <p class="empty-note-text">{props.text}</p> : null}
      {props.actionLabel ? (
        <FocusZone id={props.id} kind="row" leave={props.leave || ["up", "down", "left", "right"]}>
          <div class="empty-note-actions">
            <Button id={props.id + "-action"} onEnter={props.onAction}>
              {props.actionLabel}
            </Button>
          </div>
        </FocusZone>
      ) : null}
    </div>
  );
}

/** The «‹ Назад» button of pointer mode for screens without the top bar (hidden otherwise, see screens-anime.css). */
export function PointerBack(props: { id: string }) {
  return (
    <Focusable id={props.id} class="pointer-back" role="button" onEnter={() => nav.back()}>
      <Icon name="back" size={40} />
      <span>{t("nav.back")}</span>
    </Focusable>
  );
}
