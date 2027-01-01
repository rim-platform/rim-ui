import { createContext, useContext } from "react";

import type { AppWindow } from "../utils/appWindows";

/** The RIM window the components inside are drawn in: the main window unless one is given. */
export const OwnWindowContext = createContext<AppWindow>({ id: null, win: window });

/**
 * The RIM window this component is drawn in, whose document, size and listeners it uses in place
 * of the global ones.
 */
export function useOwnWindow(): AppWindow {
  return useContext(OwnWindowContext);
}
