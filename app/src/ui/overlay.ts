// App-level overlays: a context-hint override for the hint bar and the modal dialog layer (rendered by <App>, above the
// top bar, like the exit dialog). Plain stores, no DOM.
import type { DialogProps } from "./Dialog";

export interface Hint {
  color: "red" | "green" | "yellow" | "blue";
  label: string;
}

type Listener = () => void;

function store<T>(initial: T) {
  let value = initial;
  const listeners: Listener[] = [];
  return {
    get: (): T => value,
    set(v: T): void {
      value = v;
      for (const l of listeners.slice()) l();
    },
    subscribe(fn: Listener): () => void {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
  };
}

/** hints of the focused widget (a Keyboard publishes its colour keys); null = the screen's default legend */
export const contextHints = store<Hint[] | null>(null);

/** the dialog shown by the app shell, or null */
export const dialogLayer = store<DialogProps | null>(null);

/** Open a modal dialog in the app-level layer; returns a function that closes exactly this dialog. */
export function openDialog(props: DialogProps): () => void {
  dialogLayer.set(props);
  return () => {
    if (dialogLayer.get() === props) dialogLayer.set(null);
  };
}
