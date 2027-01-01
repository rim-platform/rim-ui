import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { activeAppWindow, appWindows, onAppWindow } from "../utils/appWindows";
import { OwnWindowContext } from "./ownWindow";

/**
 * Draws a dialog in the RIM window the person used last when it opened, although the main
 * window's page holds it. When that window closes, the dialog shows in the main one.
 */
export function InActiveWindow({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState(activeAppWindow);

  useEffect(() => {
    if (target.id === null) return;
    let shown = true;
    const stop = onAppWindow(({ id }) =>
      id === target.id
        ? () => {
            if (shown) setTarget(appWindows()[0]);
          }
        : undefined,
    );
    return () => {
      shown = false;
      stop();
    };
  }, [target]);

  if (target.id === null) return children;
  return createPortal(
    <OwnWindowContext value={{ id: target.id, win: target.win }}>{children}</OwnWindowContext>,
    target.win.document.body,
  );
}
