import type { RefObject } from "preact";

/**
 * The screen's hidden-but-focusable real input for voice (docs/ARCHITECTURE.md §8): focusing it opens the system
 * keyboard whose mic key / the Magic Remote mic dictates into it. Pass the ref to `voice.start(ref.current, ...)`.
 * It is not a focus-engine node: it only takes DOM focus while dictating.
 */
export function VoiceInput(props: { inputRef: RefObject<HTMLInputElement>; onSubmit?: () => void }) {
  return (
    <input
      class="voice-input"
      ref={props.inputRef}
      type="search"
      tabIndex={-1}
      autocomplete="off"
      onKeyDown={(e) => {
        if (e.keyCode === 13 && props.onSubmit) props.onSubmit();
      }}
    />
  );
}
