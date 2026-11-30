// «Следующая серия через 10 с» (UX §3.6): bottom-right card with a draining bar and two buttons.
import { useEffect, useState } from "preact/hooks";
import { FocusZone } from "../../focus";
import { t } from "../../i18n/ru";
import { Button } from "../../ui/Button";

export interface NextCardProps {
  left: number;
  total: number;
  nextPath: string;
  poster?: string;
  onNow: () => void;
  onCancel: () => void;
}

/** «Серия 8» from ".../episode-8.html"; empty for films and other paths */
export function episodeLabel(path: string): string {
  const m = /episode-(\d+)\.html$/.exec(path);
  return m ? t("player.ep_n", { n: m[1] }) : "";
}

export function NextCard(props: NextCardProps) {
  // the bar drains with one CSS transition over the whole countdown (transform only)
  const [drain, setDrain] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setDrain(true), 60);
    return () => clearTimeout(id);
  }, []);
  const label = episodeLabel(props.nextPath);
  return (
    <div class="next-card" role="dialog" aria-label={t("player.next")}>
      <div class="next-card-top">
        <div
          class="next-card-thumb"
          style={props.poster ? "background-image:url(" + JSON.stringify(props.poster) + ")" : undefined}
        />
        <div class="next-card-text">
          <div class="next-card-title">{label || t("player.next")}</div>
          <div class="next-card-count">{t("player.next_in", { n: props.left })}</div>
        </div>
      </div>
      <div class="next-card-bar">
        <div
          class={"next-card-bar-fill" + (drain ? " is-draining" : "")}
          style={drain ? "transition-duration:" + props.total + "s" : undefined}
        />
      </div>
      <FocusZone id="p-next-card" kind="row" leave="none">
        <div class="next-card-actions">
          <Button id="p-watch" primary autoFocus onEnter={props.onNow}>
            {t("player.watch_now")}
          </Button>
          <Button id="p-cancel" onEnter={props.onCancel}>
            {t("player.cancel")}
          </Button>
        </div>
      </FocusZone>
    </div>
  );
}
