import { windowOf } from "../utils/realm";

/** Gap between the viewport edge and a menu pushed back inside it. */
const VIEWPORT_MARGIN = 8;

/**
 * Moves a menu panel to `x`, `y`, kept inside the viewport. `flipX`, for a submenu, is the
 * parent row's left edge: a panel that does not fit to the right opens to the left of it.
 */
export function placePanel(panel: HTMLElement, x: number, y: number, flipX?: number) {
  const rect = panel.getBoundingClientRect();
  const { innerWidth: vw, innerHeight: vh } = windowOf(panel);

  if (x + rect.width > vw) {
    x = flipX !== undefined ? flipX - rect.width : vw - rect.width - VIEWPORT_MARGIN;
  }
  if (y + rect.height > vh) y = vh - rect.height - VIEWPORT_MARGIN;
  if (x < 0) x = VIEWPORT_MARGIN;
  if (y < 0) y = VIEWPORT_MARGIN;

  panel.style.left = `${x}px`;
  panel.style.top = `${y}px`;
}
