import { useEffect, type RefObject } from "react";

/**
 * Closes a menu or popover when the person taps anywhere outside it, or presses Escape.
 *
 * Put the ref on a wrapper that holds BOTH the trigger button and the menu. A tap on the trigger is then
 * "inside", so the trigger's own click toggles the menu (one tap opens, the next tap closes) and the
 * outside handler never fights with it.
 *
 * This replaces the full screen invisible button trick. That trick breaks inside a header that uses a
 * blur effect, because such a header becomes the box a fixed element is measured against, so the button
 * only covered the header and taps lower on the screen never reached it.
 */
export function useDismiss(open: boolean, ref: RefObject < HTMLElement | null > , onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    
    function onPointerDown(event: PointerEvent) {
      const root = ref.current;
      if (root && !root.contains(event.target as Node)) onClose();
    }
    
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    
    // Capture phase, so a tap that something else stops from bubbling still closes the menu.
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, ref, onClose]);
}