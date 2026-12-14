/** How long a revealed section stays highlighted, in milliseconds. */
export const SETTINGS_HIGHLIGHT_MS = 1500;

const POLL_MS = 50;
const POLL_LIMIT = 60;

/**
 * Scrolls the section marked `data-settings-anchor="<anchorId>"` to the top and highlights it
 * for a moment, opening any folded `<details>` around it. A tab loads on demand, so the section
 * is looked for until it shows up. Once found, the section takes focus so a screen reader reads it.
 *
 * @param anchorId - The anchor's id.
 * @param onMissing - Called once when the section never showed up and the wait ended.
 * @returns A function that stops the wait.
 */
export function revealSettingsAnchor(anchorId: string, onMissing?: () => void): () => void {
  let tries = 0;
  let highlighted: HTMLElement | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  const find = (): HTMLElement | null =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-settings-anchor]")).find(
      (element) => element.dataset.settingsAnchor === anchorId,
    ) ?? null;
  const poll = setInterval(() => {
    tries += 1;
    const element = find();
    if (!element) {
      if (tries >= POLL_LIMIT) {
        clearInterval(poll);
        onMissing?.();
      }
      return;
    }
    clearInterval(poll);
    for (
      let fold = element.closest("details");
      fold;
      fold = fold.parentElement?.closest("details") ?? null
    ) {
      fold.open = true;
    }
    element.scrollIntoView({ block: "start" });
    if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
    element.focus({ preventScroll: true });
    element.setAttribute("data-settings-highlight", "");
    highlighted = element;
    clearTimer = setTimeout(
      () => highlighted?.removeAttribute("data-settings-highlight"),
      SETTINGS_HIGHLIGHT_MS,
    );
  }, POLL_MS);
  return () => {
    clearInterval(poll);
    clearTimeout(clearTimer);
    highlighted?.removeAttribute("data-settings-highlight");
  };
}
