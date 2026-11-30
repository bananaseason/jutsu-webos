import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { engine, Focusable } from "../focus";
import type { FocusableOptions } from "../focus";
import { onKey } from "../platform/keys";

export interface TextFieldProps extends FocusableOptions {
  value: string;
  placeholder?: string;
  password?: boolean;
  /** show password characters */
  revealed?: boolean;
  /** the field typing goes to: draws the caret */
  active?: boolean;
  /** dim while submitting */
  dimmed?: boolean;
  /** a real <input> (system keyboard) instead of our own rendering */
  native?: boolean;
  onInput?: (value: string) => void;
  /** Enter on the real input (the system keyboard's Enter) */
  onSubmit?: () => void;
  /** element at the right edge (eye toggle button) */
  trailing?: ComponentChildren;
  inputType?: "text" | "password" | "search";
  inputRef?: RefObject<HTMLInputElement>;
  class?: string;
}

/** Text field 704×88: value + caret (own keyboard) or a real <input> (system keyboard). */
export function TextField(props: TextFieldProps) {
  const inner = useRef<HTMLInputElement>(null);
  const input = props.inputRef || inner;
  const shown = props.password && !props.revealed ? "•".repeat(props.value.length) : props.value;

  // Back while the system keyboard is open: blur the input (closes the keyboard), keep focus on this field
  useEffect(() => {
    if (!props.native) return undefined;
    return onKey((k) => {
      const el = input.current;
      if (k.key === "back" && el && document.activeElement === el) {
        el.blur();
        engine.focus(props.id);
        return true;
      }
      return false;
    });
  }, [props.native, props.id]);

  return (
    <div class={"field-wrap" + (props.class ? " " + props.class : "")}>
      <Focusable
        id={props.id}
        onFocus={props.onFocus}
        onKey={props.onKey}
        nav={props.nav}
        autoFocus={props.autoFocus}
        class={"field" + (props.dimmed ? " is-dimmed" : "") + (props.active ? " is-active" : "")}
        role="textbox"
        onEnter={() => {
          if (props.native && input.current) input.current.focus();
          else if (props.onEnter) props.onEnter();
        }}
      >
        {props.native ? (
          <input
            class="field-input"
            ref={input}
            type={props.inputType || (props.password && !props.revealed ? "password" : "text")}
            value={props.value}
            placeholder={props.placeholder}
            autocomplete="off"
            autocapitalize="off"
            onInput={(e) => props.onInput && props.onInput((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.keyCode === 13) {
                e.preventDefault();
                if (input.current) input.current.blur();
                if (props.onSubmit) props.onSubmit();
              }
            }}
          />
        ) : (
          <div class="field-text">
            {shown ? (
              <span class="field-value">{shown}</span>
            ) : (
              <span class="field-placeholder">{props.placeholder}</span>
            )}
            {props.active ? <span class="caret" /> : null}
          </div>
        )}
      </Focusable>
      {props.trailing}
    </div>
  );
}
