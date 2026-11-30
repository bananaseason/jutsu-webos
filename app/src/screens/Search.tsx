import { useEffect, useRef, useState } from "preact/hooks";
import { engine, FocusZone } from "../focus";
import { t } from "../i18n/ru";
import { call } from "../platform/bridge";
import { isWebOS } from "../platform/env";
import { voice } from "../platform/voice";
import type { VoiceState } from "../platform/voice";
import { IconButton } from "../ui/Button";
import { queryOfCard } from "../art";
import { PosterCard } from "../ui/Cards";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Feedback";
import { Grid } from "../ui/Grid";
import { useBack, useSettings } from "../ui/hooks";
import { Keyboard } from "../ui/Keyboard";
import { TextField } from "../ui/TextField";
import { VoiceInput } from "../ui/VoiceInput";
import { nav } from "../nav";
import { cardYear, EmptyNote } from "./parts";
import { EMPTY_SEARCH, SearchController } from "./search-model";
import type { SearchState } from "./search-model";
import "../styles/screens-search.css";

/** the last query and its results are kept while the app runs (PRODUCT §3.3) */
let memory: SearchState | null = null;

/** tests: start from an empty search */
export function forgetSearch(): void {
  memory = null;
}

export function Search(props: { listen?: boolean }) {
  const [settings] = useSettings();
  const native = settings.keyboard === "system";
  const ctlRef = useRef<SearchController | null>(null);
  if (!ctlRef.current) {
    ctlRef.current = new SearchController({
      fetch: (query, page) => call("search", { query, page }),
      onChange: (s) => setState(s),
      initial: memory || EMPTY_SEARCH,
    });
  }
  const ctl = ctlRef.current;
  const [state, setState] = useState<SearchState>(ctl.state);
  const restored = useRef(ctl.state.items.length > 0);
  const voiceEl = useRef<HTMLInputElement>(null);
  const [mic, setMic] = useState<VoiceState>("idle");
  const afterVoice = useRef(false);
  const micAvailable = voice.available();

  useEffect(
    () => () => {
      memory = ctl.state;
      voice.stop();
      ctl.dispose();
    },
    [],
  );

  const startVoice = () => {
    afterVoice.current = true;
    voice.start(voiceEl.current, (text) => ctl.setQuery(text, 250), setMic, "s-mic");
  };

  useEffect(() => {
    if (props.listen && micAvailable) startVoice();
  }, []);

  // a dictated query: when its results arrive, focus moves to the first one
  useEffect(() => {
    if (afterVoice.current && state.status === "ok" && state.items.length > 0) {
      afterVoice.current = false;
      voice.stop();
      engine.focusZone("search-results");
    }
  }, [state.status, state.items.length, state.shown]);

  useEffect(() => {
    if (mic !== "error") return undefined;
    const tm = setTimeout(() => setMic("idle"), 4000);
    return () => clearTimeout(tm);
  }, [mic]);

  useBack(() => {
    const z = engine.zoneOf(engine.current);
    if (z === "kbd" || z === "search-results") {
      engine.focus("s-input");
      return true;
    }
    return false;
  });

  const hasResults = state.items.length > 0;
  const toResults = () => (hasResults ? { zone: "search-results" } : undefined);
  const columns = native ? 8 : 3;
  const queryReady = state.query.trim().length >= 2;

  const status =
    mic === "listening"
      ? isWebOS
        ? t("search.mic_listening_tv")
        : t("search.mic_listening")
      : mic === "error"
        ? t("search.mic_error")
        : mic === "processing"
          ? t("search.mic_processing")
          : "";

  let body;
  if (state.status === "error" && state.error) {
    body = <ErrorState id="search-err" code={state.error} onRetry={() => ctl.retry()} />;
  } else if (state.status === "loading" && !hasResults) {
    body = <Skeleton kind="poster" count={native ? 8 : 6} class="search-sk" />;
  } else if (state.status === "ok" && !hasResults) {
    body = (
      <EmptyNote
        id="search-empty"
        title={t("search.nothing")}
        text={t("search.nothing_hint")}
        actionLabel={t("kbd.clear")}
        onAction={() => {
          ctl.setQuery("");
          engine.focusZone("kbd");
        }}
        leave={["up", "left"]}
      />
    );
  } else if (!hasResults || !queryReady) {
    body = <p class="search-hint">{t("search.hint_type")}</p>;
  } else {
    body = (
      <Grid
        id="search-results"
        class={"search-grid" + (state.status === "loading" ? " is-dimmed" : "")}
        items={state.items}
        columns={columns}
        cellWidth={224}
        cellHeight={448}
        lazy={state.items.length > 240}
        hasMore={state.hasMore}
        onNearEnd={() => ctl.loadMore()}
        getKey={(c) => c.slug}
        zone={{
          // Down on the last line stays in the results (it used to fall through into the keyboard)
          leave: ["up", "left"],
          onEdge: (dir) =>
            dir === "up" ? "s-input" : dir === "left" && !native ? { zone: "kbd" } : undefined,
        }}
        footer={state.loadingMore ? <div class="grid-footer">{t("catalogue.loading_more")}</div> : null}
        renderItem={(c, i) => (
          <PosterCard
            id={"s-r-" + c.slug}
            title={c.title}
            poster={c.poster}
            art={queryOfCard(c)}
            label={cardYear(c)}
            autoFocus={restored.current && i === 0}
            onEnter={() => nav.push("anime", { slug: c.slug })}
          />
        )}
      />
    );
  }

  return (
    <div class={"search" + (native ? " search-native" : "")}>
      <FocusZone
        id="search-bar"
        kind="row"
        onEdge={(dir) =>
          dir === "down" ? (native ? toResults() : "kbd-1-0") : dir === "right" ? toResults() : undefined
        }
      >
        <div class="search-bar">
          {micAvailable ? (
            <IconButton
              id="s-mic"
              icon="mic"
              label={t("search.mic_idle")}
              class="search-mic"
              active={mic === "listening"}
              onEnter={startVoice}
            />
          ) : null}
          <TextField
            id="s-input"
            class="search-input"
            value={state.query}
            placeholder={mic === "listening" ? t("search.mic_listening") : t("search.placeholder")}
            active={!native}
            native={native}
            inputType="search"
            autoFocus={!restored.current}
            onInput={(v) => ctl.setQuery(v)}
            onSubmit={() => ctl.submit()}
            onEnter={() => engine.focusZone("kbd")}
          />
        </div>
      </FocusZone>
      {hasResults && !native ? (
        <div class="search-count">
          {t("search.results", { n: state.items.length + (state.hasMore ? "+" : "") })}
        </div>
      ) : null}
      {native ? null : (
        <div class="search-kbd">
          <Keyboard
            variant="search"
            onChar={(c) => ctl.setQuery(ctl.state.query + c)}
            onBackspace={() => ctl.setQuery(ctl.state.query.slice(0, -1))}
            onClear={() => ctl.setQuery("")}
            onSubmit={() => ctl.submit()}
            submitLabel={t("kbd.go")}
            mic={micAvailable}
            onMic={startVoice}
            onEdge={(dir) => (dir === "up" ? "s-input" : dir === "right" ? toResults() : undefined)}
          />
          <div class="search-status" role="status">
            {status}
          </div>
        </div>
      )}
      {native ? (
        <div class="search-status search-status-native" role="status">
          {status}
        </div>
      ) : null}
      <div class="search-results">{body}</div>
      <VoiceInput inputRef={voiceEl} onSubmit={() => ctl.submit()} />
    </div>
  );
}
