import { logger } from "../../../core/logger";
import { activeWindowId, setActiveWindow } from "../../../shared/utils/appWindows";
import { desktopShowWindow } from "../../desktop-shell/api/desktopShell";

/** Shows the main window and brings it forward. */
export function showMainWindow(): void {
  desktopShowWindow().catch((error: unknown) => {
    logger.warn("[RIM:windows] could not show the main window", error);
  });
}

/** Goes on in the main window, which comes forward, when a small window was the one used last. */
export function continueInMainWindow(): void {
  if (activeWindowId() === null) return;
  setActiveWindow(null);
  showMainWindow();
}
