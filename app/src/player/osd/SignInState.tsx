// An anonymous viewer (signed in with «Смотреть без входа») opened an episode: jut.su serves episodes to accounts
// only. Not an error of the session («Нужно войти снова»): a plain call to sign in, with «Назад».
import { FocusZone } from "../../focus";
import { t } from "../../i18n/ru";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

export interface SignInStateProps {
  onSignIn: () => void;
  onBack: () => void;
}

export function SignInState(props: SignInStateProps) {
  return (
    <div class="error-state">
      <Icon name="key" size={120} class="is-muted" />
      <h1 class="error-title">{t("player.anon.title")}</h1>
      <p class="error-text">{t("player.anon.text")}</p>
      <FocusZone id="p-anon" kind="row" leave="none">
        <div class="error-actions">
          <Button id="p-anon-signin" primary autoFocus onEnter={props.onSignIn}>
            {t("err.login.action")}
          </Button>
          <Button id="p-anon-back" onEnter={props.onBack}>
            {t("nav.back")}
          </Button>
        </div>
      </FocusZone>
    </div>
  );
}
