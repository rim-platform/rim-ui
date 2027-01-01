/**
 * The small windows beside the main one. The main page opens them and draws in them, so they
 * share its state; the desktop app gives each its frame, and closes them with the page.
 */

import { listen } from "@tauri-apps/api/event";

import { logger } from "../../../core/logger";
import { toast } from "../../../shared/toast/useToastStore";
import { registerAppWindow } from "../../../shared/utils/appWindows";
import { DEFAULT_SIZE, forgetChatWindow } from "../state/useChatWindowsStore";
import {
  useSmallWindowsStore,
  type SmallWindow,
  type SmallWindowContent,
} from "../state/useSmallWindowsStore";
import { prepareDocument } from "./prepareDocument";

/** What the person is told when a small window does not open. */
export const CANNOT_OPEN_WINDOW = "RIM couldn't open a new window.";

/** How many small windows this page has asked for, which numbers them. */
let asked = 0;

/** What undoes the set-up of each open small window, by its id. */
const undo = new Map<string, () => void>();

function sameContent(a: SmallWindowContent, b: SmallWindowContent): boolean {
  if (a.kind === "agent-session") return b.kind === "agent-session" && a.key === b.key;
  return (
    b.kind === "chat" && a.workspaceId === b.workspaceId && a.conversationId === b.conversationId
  );
}

/** The small window among `windows` that shows `content`. */
export function windowShowing(
  windows: readonly SmallWindow[],
  content: SmallWindowContent,
): SmallWindow | undefined {
  return windows.find((item) => sameContent(item.content, content));
}

/** The open small window that shows `content`, if one does. */
export function smallWindowOf(content: SmallWindowContent): SmallWindow | undefined {
  return windowShowing(useSmallWindowsStore.getState().windows, content);
}

/** The desktop app's window labelled `id`, or `null` when it is gone. */
async function nativeWindow(id: string) {
  const { Window } = await import("@tauri-apps/api/window");
  return Window.getByLabel(id);
}

/** Shows and focuses the desktop app's window labelled `id`; `false` when it is gone. */
async function bringForward(id: string): Promise<boolean> {
  const found = await nativeWindow(id);
  if (!found) return false;
  await found.unminimize();
  await found.show();
  await found.setFocus();
  return true;
}

/** Stops drawing in a small window; it is then no longer one of RIM's. */
function forget(id: string): void {
  const windows = useSmallWindowsStore.getState().windows;
  if (windows.some((item) => item.id === id)) {
    useSmallWindowsStore.setState({ windows: windows.filter((item) => item.id !== id) });
  }
  undo.get(id)?.();
  undo.delete(id);
}

/** Ends the desktop app's window labelled `id`, when it is still there. */
function endNative(id: string): void {
  nativeWindow(id)
    .then((found) => found?.destroy())
    .catch((error: unknown) => {
      logger.debug(`[RIM:windows] could not close ${id}`, error);
    });
}

/**
 * Forgets a small window once it closes, however that happens. The desktop app asks this page to
 * close it, so its content goes while the window is still there: WebKitGTK crashes when a focused
 * text field is removed from a window that is gone. A window that goes without asking tells so
 * from its page, or else the desktop app does, as not every webview does the former.
 */
function followClosing(id: string, win: Window): () => void {
  // A page that left its window open, such as by loading again, leaves it empty.
  const onPageHide = () => {
    forget(id);
    endNative(id);
  };
  win.addEventListener("pagehide", onPageHide);
  const options = { target: { kind: "Window", label: id } } as const;
  const listening = [
    // With a listener for it the desktop app leaves the closing to this page.
    listen("tauri://close-requested", () => closeSmallWindow(id), options),
    listen("tauri://destroyed", () => forget(id), options),
  ];
  for (const stopListening of listening) {
    stopListening.catch((error: unknown) => {
      logger.warn(`[RIM:windows] could not follow ${id} closing`, error);
    });
  }
  return () => {
    win.removeEventListener("pagehide", onPageHide);
    for (const stopListening of listening) {
      stopListening.then(
        (stop) => stop(),
        () => {},
      );
    }
  };
}

/** How a small window opens. */
export interface SmallWindowOptions {
  /** The size of its inside in logical pixels, which the desktop app keeps within its limits. */
  size?: { width: number; height: number };
  /** `false` leaves focus where it is, and says nothing when no window could be opened. */
  focus?: boolean;
}

/**
 * Shows `content` in a small window of its own, or brings forward the one that shows it.
 *
 * @returns Whether a window shows it; when none could be opened the person is told.
 */
export function openSmallWindow(
  content: SmallWindowContent,
  { size, focus = true }: SmallWindowOptions = {},
): boolean {
  const open = smallWindowOf(content);
  if (open) {
    if (focus) focusSmallWindow(open.id);
    return true;
  }
  asked += 1;
  const id = `small-${asked}`;
  try {
    const { width, height } = size ?? DEFAULT_SIZE;
    // Not every webview tells the desktop app the features, so the address names the size too.
    const address = `about:blank#${id}${size ? `:${width}x${height}` : ""}${focus ? "" : ":unfocused"}`;
    const win = window.open(address, "_blank", `width=${width},height=${height}`);
    if (!win) throw new Error("the desktop app refused the window");
    const { root, stop } = prepareDocument(win);
    const unregister = registerAppWindow(id, win);
    const unfollow = followClosing(id, win);
    undo.set(id, () => {
      stop();
      unregister();
      unfollow();
    });
    useSmallWindowsStore.setState((state) => ({
      windows: [...state.windows, { id, content, win, root }],
    }));
    if (focus) {
      // Not every system gives a new window focus by itself.
      bringForward(id).catch((error: unknown) => {
        logger.debug(`[RIM:windows] could not focus ${id}`, error);
      });
    }
    return true;
  } catch (error) {
    logger.error("[RIM:windows] could not open a small window", error);
    endNative(id);
    if (focus) toast.error(CANNOT_OPEN_WINDOW);
    return false;
  }
}

/** Brings a small window forward, also from the taskbar. */
export function focusSmallWindow(id: string): void {
  bringForward(id).then(
    (found) => {
      if (!found) forget(id);
    },
    (error: unknown) => logger.warn(`[RIM:windows] could not bring ${id} forward`, error),
  );
}

/**
 * Closes a small window; what it showed shows in the main window again. A chat's window does not
 * open again at the next start.
 */
export function closeSmallWindow(id: string): void {
  const content = useSmallWindowsStore.getState().windows.find((item) => item.id === id)?.content;
  if (content?.kind === "chat") forgetChatWindow(content);
  forget(id);
  endNative(id);
}

/** Closes every small window as the app stops showing them; those of chats open again later. */
export function closeAllSmallWindows(): void {
  for (const { id } of useSmallWindowsStore.getState().windows) {
    forget(id);
    endNative(id);
  }
}
