import type { ComponentChildren } from "preact";
import type { ArtworkQuery } from "../../../shared/types";
import { useArtImage } from "../art/use-art";
import { Focusable } from "../focus";
import type { FocusableOptions } from "../focus";
import { t } from "../i18n/ru";
import { Icon } from "./Icon";

function bg(url: string | undefined): string | undefined {
  return url ? "background-image:url(" + JSON.stringify(url) + ")" : undefined;
}

export interface PosterCardProps extends FocusableOptions {
  title: string;
  poster?: string;
  /** the anime behind the tile: its AniList cover (banner on wide tiles) replaces `poster` once known */
  art?: ArtworkQuery;
  /** line under the title, e.g. «Серия 12» */
  label?: string;
  /** tag top-left, e.g. t("home.badge_new") */
  badge?: string;
  /** 0..100; a 6 px accent bar at the tile bottom when > 0 */
  progressPct?: number;
  /** tile is a 16:9 «Продолжить» card (400×225) instead of a 2:3 poster */
  wide?: boolean;
  class?: string;
}

/** Poster tile 200×300 (2:3) with 2-line title and optional label, badge and progress. */
export function PosterCard(props: PosterCardProps) {
  const pct = props.progressPct || 0;
  const pick = useArtImage(props.art, props.wide ? "wide" : "cover", props.poster);
  const style = bg(pick.src);
  return (
    <Focusable
      {...props}
      class={"card" + (props.wide ? " card-wide" : "") + (props.class ? " " + props.class : "")}
      role="button"
    >
      <div class="card-media">
        <div class="card-img" style={style} />
        {props.badge ? <span class="tag tag-top-left">{props.badge}</span> : null}
        {pct > 0 ? (
          <div class="progress progress-bottom">
            <div class="progress-fill" style={{ width: Math.min(100, pct) + "%" }} />
          </div>
        ) : null}
      </div>
      <div class="card-title">{props.title}</div>
      {props.label ? <div class="card-label">{props.label}</div> : null}
    </Focusable>
  );
}

export interface EpisodeCardProps extends FocusableOptions {
  /** episode number: shown big when there is no thumbnail */
  number: number | string;
  label: string;
  thumb?: string;
  watched?: boolean;
  /** 0..100 partial progress */
  progressPct?: number;
  filler?: boolean;
  /** Jutsu+ gated */
  plus?: boolean;
  /** the next-to-watch episode: accent underline under the label */
  current?: boolean;
  /** 400×225 instead of 320×180 */
  wide?: boolean;
  class?: string;
}

/** Episode tile 320×180 (16:9): thumb or numbered tile, watched check, progress, filler / Jutsu+ tags. */
export function EpisodeCard(props: EpisodeCardProps) {
  const pct = props.progressPct || 0;
  const children: ComponentChildren[] = [];
  children.push(
    <div class={"ep-media" + (props.thumb ? "" : " ep-media-empty")}>
      {props.thumb ? (
        <div class="card-img" style={bg(props.thumb)} />
      ) : (
        <span class="ep-number">{props.number}</span>
      )}
      {props.filler ? <span class="tag tag-warn tag-top-left">{t("anime.filler")}</span> : null}
      {props.plus ? (
        <span class="tag tag-warn tag-top-right">
          <Icon name="lock" size={26} /> {t("anime.plus")}
        </span>
      ) : null}
      {props.watched ? (
        <span class="watched" aria-label={t("anime.watched")}>
          <Icon name="check" size={28} />
        </span>
      ) : null}
      {pct > 0 && !props.watched ? (
        <div class="progress progress-bottom">
          <div class="progress-fill" style={{ width: Math.min(100, pct) + "%" }} />
        </div>
      ) : null}
    </div>,
  );
  return (
    <Focusable
      {...props}
      class={
        "card ep" +
        (props.wide ? " ep-wide" : "") +
        (props.watched ? " is-watched" : "") +
        (props.class ? " " + props.class : "")
      }
      role="button"
    >
      {children}
      <div class={"card-title" + (props.current ? " is-current" : "")}>{props.label}</div>
    </Focusable>
  );
}
