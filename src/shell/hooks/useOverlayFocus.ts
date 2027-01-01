import { useEffect, useRef, type RefObject } from "react";

import { useOwnWindow } from "../../shared/ui/ownWindow";
import { isHTMLElement } from "../../shared/utils/realm";

/**
 * Moves focus into the overlay `ref` points at when it mounts, unless something inside already
 * took it, and returns focus to the element that had it before the overlay opened when the
 * overlay unmounts. When that element is gone, focus goes to the composer or the main page of the
 * overlay's window. Focus the person moved elsewhere meanwhile stays where it is.
 *
 * @param ref - The overlay's root element, which must be focusable.
 */
export function useOverlayFocus(ref: RefObject<HTMLElement | null>): void {
  const { win } = useOwnWindow();
  // Saved while rendering, because a child's own focus effect runs before this one.
  const openerRef = useRef<Element | null | undefined>(undefined);
  if (openerRef.current === undefined) openerRef.current = win.document.activeElement;

  useEffect(() => {
    const doc = win.document;
    const overlay = ref.current;
    if (overlay && !overlay.contains(doc.activeElement)) {
      overlay.focus({ preventScroll: true });
    }
    return () => {
      const opener = openerRef.current;
      const active = doc.activeElement;
      const abandoned = !active || active === doc.body || overlay?.contains(active);
      if (!abandoned) return;
      const target =
        isHTMLElement(opener) && opener.isConnected && opener !== doc.body
          ? opener
          : doc.querySelector<HTMLElement>(
              '[data-composer-input], [data-session-composer], [data-panel="mainSurface"]',
            );
      target?.focus({ preventScroll: true });
    };
  }, [ref, win]);
}
