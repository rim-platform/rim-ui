import { logger } from "../../../core/logger";
import { desktopShowWindow } from "../../desktop-shell/api/desktopShell";

/** Shows the main window and brings it forward. */
export function showMainWindow(): void {
  desktopShowWindow().catch((error: unknown) => {
    logger.warn("[RIM:windows] could not show the main window", error);
  });
}
