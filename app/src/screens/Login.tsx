import { useEffect, useRef, useState } from "preact/hooks";
import { engine } from "../focus";
import type { NavTarget } from "../focus";
import { t } from "../i18n/ru";
import type { StringKey } from "../i18n/ru";
import { nav } from "../nav";
import { isServiceError, loginWith, subscribe } from "../platform/bridge";
import { storage } from "../platform/storage";
import { Button, IconButton } from "../ui/Button";
import { FocusZone } from "../focus";
import { useBack, useSettings } from "../ui/hooks";
import { Keyboard } from "../ui/Keyboard";
import { Spinner } from "../ui/Feedback";
import { Icon } from "../ui/Icon";
import { qrShape } from "../ui/qr";
import type { QrShape } from "../ui/qr";
import { Pairing, serviceApi } from "./pairing";
import type { PairInfo } from "./pairing";
import { TextField } from "../ui/TextField";
import { afterSignIn } from "../platform/launch";

/** idle time before the QR card dims */
export const QR_DIM_MS = 120000;

type Field = "login" | "password";

function Mark() {
  return (
    <svg class="login-mark" viewBox="0 0 512 512" width="96" height="96" aria-hidden="true">
      <circle
        cx="256"
        cy="256"
        r="150"
        fill="none"
        stroke="#FF6B3D"
        stroke-width="40"
        stroke-linecap="round"
        stroke-dasharray="750 193"
        transform="rotate(-20 256 256)"
      />
      <path
        d="M214 184v144l128-72z"
        fill="#F2F2F5"
        stroke="#F2F2F5"
        stroke-width="20"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** the first letter key (not the digit row): where «Ввести с пульта» lands */
function focusKeyboard(): void {
  if (!engine.focus("kbd-1-0")) engine.focusZone("kbd");
}

function errorKey(code: string): StringKey {
  return code === "auth_failed"
    ? "signin.bad_credentials"
    : code === "cloudflare"
      ? "err.wait.title"
      : "signin.network";
}

/** The QR card (UX §3.1): scan with the phone, type the credentials there. */
function PhoneCard(props: { info: PairInfo | null; receiving: boolean; onRemote: () => void }) {
  const [shape, setShape] = useState<QrShape | null>(null);
  const url = (props.info && props.info.url) || "";
  useEffect(() => {
    setShape(url ? qrShape(url) : null);
  }, [url]);
  // the white card is the brightest thing on the TV: dim it after QR_DIM_MS without input, any key brings it back
  const [dim, setDim] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => setDim(true), QR_DIM_MS);
    };
    const wake = () => {
      setDim(false);
      arm();
    };
    arm();
    window.addEventListener("keydown", wake, true);
    window.addEventListener("mousemove", wake, true);
    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener("keydown", wake, true);
      window.removeEventListener("mousemove", wake, true);
    };
  }, []);
  return (
    <div class="login-phone">
      <h2 class="login-phone-title">{t("signin.phone.title")}</h2>
      <div class="login-phone-body">
        <div class={"qr-card" + (dim ? " is-dim" : "")} aria-hidden="true">
          {props.receiving ? (
            <div class="qr-busy">
              <Spinner size={96} />
              <div class="qr-busy-text">{t("signin.busy")}</div>
            </div>
          ) : shape ? (
            <svg class="qr" viewBox={"0 0 " + shape.size + " " + shape.size} shape-rendering="crispEdges">
              <path d={shape.path} fill="#000" />
            </svg>
          ) : null}
        </div>
        <ol class="login-steps">
          <li>{t("signin.phone.step1")}</li>
          <li>{t("signin.phone.step2")}</li>
          <li>{t("signin.phone.step3")}</li>
        </ol>
      </div>
      <div class="login-phone-url">
        {props.receiving ? t("signin.phone.received") : url.replace(/^http:\/\//, "")}
      </div>
      <FocusZone id="phone" kind="column" leave="all">
        <Button id="f-remote" link onEnter={props.onRemote} nav={{ down: "f-anon" }}>
          {t("signin.phone.remote")}
        </Button>
      </FocusZone>
    </div>
  );
}

/** Sign-in (UX §3.1). Props: `onDone` (default: Home). */
export function Login(props: { onDone?: () => void }) {
  const [settings, setSettings] = useSettings();
  const native = settings.keyboard === "system";
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [active, setActiveState] = useState<Field>("login");
  const activeRef = useRef<Field>("login");
  const setActive = (f: Field) => {
    activeRef.current = f;
    setActiveState(f);
  };
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StringKey | null>(null);
  const pwInput = useRef<HTMLInputElement>(null);

  // phone sign-in (QR): shown first; the on-screen keyboard replaces it when the user starts typing on the TV
  const [mode, setMode] = useState<"qr" | "keys">("qr");
  const [pairInfo, setPairInfo] = useState<PairInfo | null>(null);
  const [pairDead, setPairDead] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const pairing = useRef<Pairing | null>(null);
  const kbdNext = useRef(false);
  const showQr = !native && !pairDead && (mode === "qr" || receiving);

  const done = () => {
    if (props.onDone) props.onDone();
    else afterSignIn(); // home, or the episode a deep link (Home Assistant) asked for before the sign-in
  };

  const phoneLogin = async (phoneUser: string, phonePass: string) => {
    setReceiving(true);
    setError(null);
    try {
      await loginWith(phoneUser, phonePass);
      storage.setCred({ login: phoneUser, password: phonePass });
      if (pairing.current) await pairing.current.finish(true);
      done();
    } catch (e) {
      const code = isServiceError(e) ? e.code : "network";
      setError(errorKey(code));
      if (pairing.current)
        await pairing.current.finish(
          false,
          t(code === "auth_failed" ? "signin.phone.bad" : "signin.phone.net"),
        );
      setReceiving(false);
    }
  };
  const phoneLoginRef = useRef(phoneLogin);
  phoneLoginRef.current = phoneLogin;

  useEffect(() => {
    if (!showQr) return undefined;
    const p = new Pairing(serviceApi, {
      onInfo: setPairInfo,
      onUnavailable: () => setPairDead(true),
      onReceived: (l, pw) => void phoneLoginRef.current(l, pw),
    });
    pairing.current = p;
    void p.begin();
    // the service (and its pairing server) must not be reaped while the QR is on screen
    const unhold = subscribe("keepAlive", {}, () => undefined);
    return () => {
      unhold();
      p.dispose();
      pairing.current = null;
      setPairInfo(null);
    };
  }, [showQr]);

  // the keyboard has just replaced the QR card: move focus into it
  useEffect(() => {
    if (mode === "keys" && kbdNext.current) {
      kbdNext.current = false;
      focusKeyboard();
    }
  }, [mode]);

  const openKeyboard = () => {
    if (mode === "qr" && !native) {
      kbdNext.current = true;
      setMode("keys");
    } else focusKeyboard();
  };
  const openPhone = () => {
    setMode("qr");
    setPairDead(false);
    engine.focus("f-login");
  };

  const setField = (f: Field, fn: (v: string) => string) => {
    setError(null);
    // functional updates: keys can arrive faster than re-renders
    if (f === "login") setLogin(fn);
    else setPassword(fn);
  };

  const submit = async () => {
    if (busy) return;
    if (!login || !password) {
      setError("signin.empty_field");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await loginWith(login, password);
      storage.setCred({ login, password }); // «remember» is always on (PRODUCT D4)
      done();
    } catch (e) {
      setBusy(false);
      const code = isServiceError(e) ? e.code : "network";
      setError(errorKey(code));
      if (code === "auth_failed") setPassword("");
    }
  };

  // keyboard's submit key: «Далее» moves to the next empty field, «Войти» submits
  const kbdSubmit = () => {
    if (login && password) void submit();
    else setActive(!login ? "login" : "password");
  };

  useBack(() => {
    // Back from the keyboard returns to the field
    if (engine.zoneOf(engine.current) === "kbd") {
      engine.focus("f-" + active);
      return true;
    }
    return false;
  });

  const kbdEdge = (dir: string): NavTarget =>
    dir === "left" ? "f-" + active : dir === "down" ? (pairDead ? "f-anon" : "f-phone") : undefined;
  const toKeyboard = openKeyboard;

  const eye = (
    <IconButton
      id="f-eye"
      icon={reveal ? "eye-off" : "eye"}
      label={t(reveal ? "signin.hide_password" : "signin.show_password")}
      class="field-eye"
      onEnter={() => setReveal(!reveal)}
    />
  );

  return (
    <div class={"login" + (native ? " login-native" : "")}>
      <Mark />
      <div class="login-col">
        <h1 class="display">{t("signin.title")}</h1>
        <p class="login-sub">{t("signin.subtitle")}</p>
        <FocusZone id="form" kind="column" leave={["right"]}>
          <div class="login-label">{t("signin.login")}</div>
          <TextField
            id="f-login"
            value={login}
            active={!native && !showQr && active === "login"}
            dimmed={busy}
            native={native}
            autoFocus
            onFocus={() => setActive("login")}
            onInput={setLogin}
            onSubmit={() => {
              engine.focus("f-password");
              if (pwInput.current) pwInput.current.focus();
            }}
            onEnter={toKeyboard}
          />
          <div class="login-label">{t("signin.password")}</div>
          <TextField
            id="f-password"
            value={password}
            password
            revealed={reveal}
            active={!native && !showQr && active === "password"}
            dimmed={busy}
            native={native}
            inputRef={pwInput}
            onFocus={() => setActive("password")}
            onInput={setPassword}
            onSubmit={() => void submit()}
            onEnter={toKeyboard}
            trailing={eye}
          />
          <Button id="f-submit" primary block disabled={busy} onEnter={() => void submit()}>
            {busy ? t("signin.busy") : t("signin.submit")}
          </Button>
          <div class="login-error" role="alert">
            {error ? (
              <span class="login-error-text">
                <Icon name="alert" size={32} />
                {t(error)}
              </span>
            ) : null}
          </div>
          <Button
            id="f-anon"
            link
            onEnter={() => {
              storage.setAnon(true);
              nav.reset("home");
            }}
          >
            {t("signin.anonymous")}
          </Button>
          <Button id="f-kbd-mode" link onEnter={() => setSettings({ keyboard: native ? "own" : "system" })}>
            {native ? t("signin.own_keyboard") : t("signin.system_keyboard")}
          </Button>
        </FocusZone>
      </div>
      {native ? null : showQr ? (
        <div class="login-kbd">
          <PhoneCard info={pairInfo} receiving={receiving} onRemote={openKeyboard} />
        </div>
      ) : (
        <div class="login-kbd">
          <Keyboard
            variant="signin"
            onChar={(c) => setField(activeRef.current, (v) => v + c)}
            onBackspace={() => setField(activeRef.current, (v) => v.slice(0, -1))}
            onClear={() => setField(activeRef.current, () => "")}
            onSubmit={kbdSubmit}
            submitLabel={login && password ? t("signin.submit") : t("signin.next")}
            onEdge={kbdEdge}
          />
          {pairDead ? null : (
            <FocusZone id="phone" kind="column" leave="all">
              <Button
                id="f-phone"
                link
                onEnter={openPhone}
                nav={{ up: { zone: "kbd" }, left: "f-" + active, down: "f-anon" }}
              >
                {t("signin.phone.link")}
              </Button>
            </FocusZone>
          )}
        </div>
      )}
    </div>
  );
}
