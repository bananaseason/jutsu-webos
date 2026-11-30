import type { ComponentChildren } from "preact";
import { Focusable } from "../focus";
import type { FocusableOptions } from "../focus";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export interface ButtonProps extends FocusableOptions {
  children?: ComponentChildren;
  primary?: boolean;
  icon?: IconName;
  disabled?: boolean;
  /** full width of the container */
  block?: boolean;
  /** text-only look (links such as «Системная клавиатура») */
  link?: boolean;
  class?: string;
  style?: string;
}

/** 88 px high pill. Primary = accent fill; focus = white fill + ring (UX §1.4). */
export function Button(props: ButtonProps) {
  const cls =
    "btn" +
    (props.primary ? " btn-primary" : "") +
    (props.link ? " btn-link" : "") +
    (props.block ? " btn-block" : "") +
    (props.disabled ? " is-disabled" : "") +
    (props.class ? " " + props.class : "");
  return (
    <Focusable
      {...props}
      class={cls}
      role="button"
      onEnter={() => {
        if (!props.disabled && props.onEnter) props.onEnter();
      }}
    >
      {props.icon ? <Icon name={props.icon} size={40} class="btn-icon" /> : null}
      <span class="btn-label">{props.children}</span>
    </Focusable>
  );
}

export interface IconButtonProps extends FocusableOptions {
  icon: IconName;
  label: string;
  class?: string;
  active?: boolean;
  size?: number;
}

/** 96×96 round icon button (glyph 48). `label` is the accessible name. */
export function IconButton(props: IconButtonProps) {
  return (
    <Focusable
      {...props}
      class={"icon-btn" + (props.active ? " is-active" : "") + (props.class ? " " + props.class : "")}
      role="button"
      aria-label={props.label}
    >
      <Icon name={props.icon} size={props.size || 48} />
    </Focusable>
  );
}

export interface ChipProps extends FocusableOptions {
  children?: ComponentChildren;
  selected?: boolean;
  class?: string;
}

/** 80 px high chip (top bar tabs, filter chips, season tabs); selected = accent underline. */
export function Chip(props: ChipProps) {
  return (
    <Focusable
      {...props}
      class={"chip" + (props.selected ? " is-selected" : "") + (props.class ? " " + props.class : "")}
      role="button"
    >
      <span class="chip-label">{props.children}</span>
      <span class="chip-underline" />
    </Focusable>
  );
}

export interface CheckboxProps extends FocusableOptions {
  checked: boolean;
  label: string;
  onToggle: (v: boolean) => void;
}

/** Checkbox row: glyph + label (state is the check glyph, not colour). */
export function Checkbox(props: CheckboxProps) {
  return (
    <Focusable {...props} class="checkbox" role="button" onEnter={() => props.onToggle(!props.checked)}>
      <span class={"checkbox-box" + (props.checked ? " is-checked" : "")}>
        {props.checked ? <Icon name="check" size={32} /> : null}
      </span>
      <span class="checkbox-label">{props.label}</span>
    </Focusable>
  );
}
