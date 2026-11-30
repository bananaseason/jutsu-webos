// «Вы ещё смотрите?» after three autoplayed episodes without a key press (PRODUCT D6): pauses the video.
import { t } from "../../i18n/ru";
import { Dialog } from "../../ui/Dialog";

export interface StillWatchingProps {
  onYes: () => void;
  onList: () => void;
}

export function StillWatching(props: StillWatchingProps) {
  return (
    <Dialog
      title={t("player.still_watching")}
      text={t("player.still_text")}
      initial="yes"
      onClose={props.onList}
      actions={[
        { id: "yes", label: t("player.still_yes"), primary: true, onSelect: props.onYes },
        { id: "list", label: t("player.to_list"), onSelect: props.onList },
      ]}
    />
  );
}
