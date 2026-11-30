import { useEffect, useState } from "preact/hooks";
import type { ErrorCode } from "../../../shared/types";
import { FocusZone } from "../focus";
import { t } from "../i18n/ru";
import type { StringKey } from "../i18n/ru";
import { Button } from "./Button";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export interface ErrorStateProps {
  /** service error code (docs/ARCHITECTURE.md §9) */
  code?: ErrorCode;
  /** variants outside the service codes */
  kind?: "video" | "nothing";
  /** «Повторить» */
  onRetry?: () => void;
  /** secondary action, label `backLabel` (default «Назад») */
  onBack?: () => void;
  backLabel?: string;
  /** primary action of gated / login_required (e.g. to the anime page / sign-in) */
  onAction?: () => void;
  /** primary action label override */
  actionLabel?: string;
  /** zone/ids prefix when several are on screen (default "err") */
  id?: string;
}

interface View {
  icon: IconName;
  err: boolean;
  warn?: boolean;
  title: StringKey;
  text?: StringKey;
  primary: "retry" | "action";
  action?: StringKey;
}

function view(code: ErrorCode | undefined, kind: string | undefined): View {
  if (kind === "video")
    return {
      icon: "play-off",
      err: true,
      title: "err.video.title",
      text: "err.video.text",
      primary: "retry",
    };
  if (kind === "nothing")
    return {
      icon: "search",
      err: false,
      title: "search.nothing",
      text: "search.nothing_hint",
      primary: "action",
      action: "kbd.clear",
    };
  switch (code) {
    case "gated":
      return {
        icon: "lock",
        err: false,
        warn: true,
        title: "err.plus.title",
        text: "err.plus.text",
        primary: "action",
        action: "err.plus.action",
      };
    case "login_required":
      return {
        icon: "key",
        err: true,
        title: "err.login.title",
        text: "err.login.text",
        primary: "action",
        action: "err.login.action",
      };
    case "auth_failed":
      return { icon: "key", err: true, title: "signin.bad_credentials", primary: "retry" };
    case "network":
      return {
        icon: "cloud-off",
        err: true,
        title: "err.network.title",
        text: "err.network.text",
        primary: "retry",
      };
    case "cloudflare":
      return {
        icon: "hourglass",
        err: true,
        title: "err.wait.title",
        text: "err.wait.text",
        primary: "retry",
      };
    case "parse":
      return { icon: "alert", err: true, title: "err.parse.title", text: "err.parse.text", primary: "retry" };
    case "not_found":
      return { icon: "search", err: false, title: "err.notfound", primary: "retry" };
    default:
      return { icon: "alert", err: true, title: "err.generic", primary: "retry" };
  }
}

/** Full-area error / empty state: icon, title, text, actions. Initial focus = the primary action. */
export function ErrorState(props: ErrorStateProps) {
  const v = view(props.code, props.kind);
  const id = props.id || "err";
  // Cloudflare: «Повторить» is disabled for 10 s with a countdown
  const [wait, setWait] = useState(props.code === "cloudflare" ? 10 : 0);
  useEffect(() => {
    if (wait <= 0) return undefined;
    const tm = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(tm);
  }, [wait]);

  const primaryIsRetry = v.primary === "retry";
  const primaryLabel = primaryIsRetry
    ? t("err.retry") + (wait > 0 ? " (" + wait + ")" : "")
    : props.actionLabel || (v.action ? t(v.action) : t("common.ok"));
  const primaryDisabled = primaryIsRetry && wait > 0;
  const onPrimary = primaryIsRetry ? props.onRetry : props.onAction;

  return (
    <div class="error-state">
      <Icon name={v.icon} size={120} class={v.err ? "is-err" : v.warn ? "is-warn" : "is-muted"} />
      <h1 class="error-title">{t(v.title)}</h1>
      {v.text ? <p class="error-text">{t(v.text)}</p> : null}
      <FocusZone id={id} kind="row" leave="none">
        <div class="error-actions">
          <Button id={id + "-primary"} primary autoFocus disabled={primaryDisabled} onEnter={onPrimary}>
            {primaryLabel}
          </Button>
          {props.onBack ? (
            <Button id={id + "-back"} onEnter={props.onBack}>
              {props.backLabel || t("nav.back")}
            </Button>
          ) : null}
        </div>
      </FocusZone>
    </div>
  );
}
