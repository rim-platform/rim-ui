import type { KeyboardEvent } from "react";

import { hostDialogOpen } from "../../shared/ui/hostDialogs";
import { isElement, isNode, windowOf } from "../../shared/utils/realm";

/**
 * Runs `close` for an Escape that nothing else took: not one a text field's suggestions or an
 * inline prompt own, not one already handled, not one meant for an open dialog, and not one from
 * a portal whose DOM lies outside the overlay, and not one while any dialog or menu is open.
 *
 * @param event - The key event that reached the overlay.
 * @param close - Closes the overlay.
 */
export function closeOnEscape(event: KeyboardEvent, close: () => void): void {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (hostDialogOpen(windowOf(event.currentTarget))) return;
  // A picker or menu that is open closes itself on this Escape, from a listener on the document
  // that runs after this one.
  if (event.currentTarget.ownerDocument.querySelector('[role="dialog"], [role="menu"]')) return;
  // React events bubble through portals: an Escape from something rendered elsewhere in the
  // document belongs to that one.
  if (!isNode(event.target) || !event.currentTarget.contains(event.target)) return;
  if (
    isElement(event.target) &&
    event.target.closest("[data-suggestions-open], [data-owns-escape]")
  ) {
    return;
  }
  event.preventDefault();
  close();
}
