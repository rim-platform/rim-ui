import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { OwnWindowContext } from "../shared/ui/ownWindow";

/** Draws `children` in the small window `win`, as the app does. */
export function InOtherWindow({
  win,
  id = "small-1",
  children,
}: {
  win: Window;
  id?: string;
  children: ReactNode;
}) {
  return createPortal(
    <OwnWindowContext value={{ id, win }}>{children}</OwnWindowContext>,
    win.document.body,
  );
}
