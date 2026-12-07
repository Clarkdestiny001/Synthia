import { useEffect, useState } from "react";
import { isKeyboardOpen } from "./chat.logic";

export interface ViewportState {
  /** Height of the area actually visible (shrinks when the iPhone keyboard opens). Null when unknown. */
  height: number | null;
  keyboardOpen: boolean;
}

/**
 * On iPhone the keyboard does not resize the page, it covers it. The visual viewport does shrink, so
 * the chat sizes itself to that and the composer stays above the keyboard.
 */
export function useVisualViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>({ height: null, keyboardOpen: false });

  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;

    const update = () => {
      const open = isKeyboardOpen(window.innerHeight, vv.height);
      setState((prev) =>
        prev.height === vv.height && prev.keyboardOpen === open ? prev : { height: vv.height, keyboardOpen: open }
      );
      // Safari pans the page up when the keyboard opens. Pan it back so the header stays put.
      if (open && window.scrollY !== 0) window.scrollTo(0, 0);
    };

    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return state;
}
