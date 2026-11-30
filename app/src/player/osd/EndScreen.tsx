// End of the episode without a countdown: autoplay off («Серия закончилась» + «Следующая серия») or the last
// released episode («Это последняя вышедшая серия»).
import { FocusZone } from "../../focus";
import { t } from "../../i18n/ru";
import { Button } from "../../ui/Button";

export interface EndScreenProps {
  /** absent = the last released episode */
  nextPath?: string;
  onNext: () => void;
  onList: () => void;
}

export function EndScreen(props: EndScreenProps) {
  return (
    <div class="end-screen">
      <h1 class="end-title">{t(props.nextPath ? "player.ended" : "player.last_released")}</h1>
      <FocusZone id="p-end" kind="row" leave="none">
        <div class="end-actions">
          {props.nextPath ? (
            <Button id="p-end-next" primary autoFocus icon="next" onEnter={props.onNext}>
              {t("player.next")}
            </Button>
          ) : null}
          <Button
            id="p-end-list"
            primary={!props.nextPath}
            autoFocus={!props.nextPath}
            onEnter={props.onList}
          >
            {t("player.to_list")}
          </Button>
        </div>
      </FocusZone>
    </div>
  );
}
