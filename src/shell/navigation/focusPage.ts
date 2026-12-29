import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useShellStore } from "../state/useShellStore";

/** How long to wait, in milliseconds, for a conversation's composer to appear. */
const COMPOSER_WAIT_MS = 10_000;

/** Ends the call in progress. */
let cancel: () => void = () => {};

/** Whether focus is on no element. */
function focusOnNothing(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/** The main panel of the page shown, if there is one. */
function mainPanel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-panel="mainSurface"]');
}

/** The composer of the conversation or agent session shown, when it is there and can take focus. */
function enabledComposer(): HTMLTextAreaElement | null {
  const { kind } = useShellStore.getState().mainSurface;
  if (kind !== "conversation" && kind !== "agent-session") return null;
  const composer = document.querySelector<HTMLTextAreaElement>(
    kind === "conversation" ? "[data-composer-input]" : "[data-session-composer]",
  );
  return composer && !composer.disabled ? composer : null;
}

/** What tells the page shown from another. */
function pageShown(): string {
  const shell = useShellStore.getState();
  const { workspaceId } = useWorkspaceStore.getState();
  return JSON.stringify([workspaceId, shell.mainSurface, shell.selectedConversationId]);
}

/**
 * Focuses the composer when it appears, while the page stays the same and focus stays on nothing
 * or on the main panel.
 */
function waitForComposer(): void {
  const page = pageShown();
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    stopShell();
    stopWorkspace();
    document.removeEventListener("focusin", stopOnOtherFocus);
  };
  const free = () => focusOnNothing() || document.activeElement === mainPanel();
  const stopOnOtherFocus = () => {
    if (!free()) stop();
  };
  const stopOnOtherPage = () => {
    if (pageShown() !== page) stop();
  };
  const observer = new MutationObserver(() => {
    if (!free()) {
      stop();
      return;
    }
    const composer = enabledComposer();
    if (!composer) return;
    stop();
    composer.focus({ preventScroll: true });
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  const timer = setTimeout(stop, COMPOSER_WAIT_MS);
  const stopShell = useShellStore.subscribe(stopOnOtherPage);
  const stopWorkspace = useWorkspaceStore.subscribe(stopOnOtherPage);
  document.addEventListener("focusin", stopOnOtherFocus);
  cancel = stop;
}

/**
 * On the next frame, gives focus to the page shown, whatever outside it had focus: to the
 * composer of a conversation or an agent session, else to the main panel, unless something in the
 * panel has focus already. A conversation's composer that is not there yet takes focus when it
 * appears, within ten seconds.
 */
export function focusPageSoon(): void {
  cancel();
  const frame = requestAnimationFrame(() => {
    const composer = enabledComposer();
    if (composer) {
      composer.focus({ preventScroll: true });
      return;
    }
    const panel = mainPanel();
    if (!panel?.contains(document.activeElement)) panel?.focus({ preventScroll: true });
    if (useShellStore.getState().mainSurface.kind === "conversation") waitForComposer();
  });
  cancel = () => cancelAnimationFrame(frame);
}
