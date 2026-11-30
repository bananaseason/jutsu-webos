// «Пропустить опенинг / эндинг» (UX §3.6): bottom right, accent fill, non-modal. OK / Red skip it (Player's keys);
// a click does too. Keeps its text while it fades out.
import { useRef } from "preact/hooks";
import { FocusZone, Focusable } from "../../focus";
import { t } from "../../i18n/ru";
import { Icon } from "../../ui/Icon";

export interface SkipToastProps {
  kind: "opening" | "ending" | null;
  /** the OSD is open: the toast moves up above the bar and takes focus (the OSD row has no skip button of its own) */
  osdOpen: boolean;
  onSkip: () => void;
}

export function SkipToast(props: SkipToastProps) {
  const last = useRef<"opening" | "ending">("opening");
  if (props.kind) last.current = props.kind;
  const label = t(last.current === "opening" ? "player.skip_opening" : "player.skip_ending");
  const body = [
    <span class="skip-toast-label" key="l">
      {label}
    </span>,
    <Icon name="play" size={40} key="i" />,
  ];
  const cls = "skip-toast" + (props.kind ? " is-visible" : "") + (props.osdOpen ? " is-raised" : "");
  if (props.kind && props.osdOpen) {
    return (
      <FocusZone id="p-skip-zone" kind="row" leave={["up", "down", "left"]}>
        <Focusable id="p-skip" class={cls} role="button" aria-label={label} onEnter={props.onSkip}>
          {body}
        </Focusable>
      </FocusZone>
    );
  }
  return (
    <div class={cls} role="button" aria-label={label} onClick={() => props.kind && props.onSkip()}>
      {body}
    </div>
  );
}
