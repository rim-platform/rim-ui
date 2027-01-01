import { useEffect, type ReactNode } from "react";

import { TitleBar } from "../../../shell/components/TitleBar";
import { ToastContainer } from "../../../shared/toast";
import { useOwnWindow } from "../../../shared/ui/ownWindow";
import { SurfaceErrorBoundary } from "../../../shared/ui/SurfaceErrorBoundary";

/**
 * A small window's page: its title bar, its content under it, and the toasts while it is the
 * window used last.
 *
 * @param surface - What the content is called when it fails to draw.
 * @param title - What the title bar calls the content.
 * @param detail - The line under the title.
 * @param windowTitle - The title the system shows for the window, such as in the taskbar.
 */
export function SmallWindowFrame({
  surface,
  title,
  detail,
  windowTitle,
  children,
}: {
  surface: string;
  title: string;
  detail: ReactNode;
  windowTitle: string;
  children: ReactNode;
}) {
  const { id, win } = useOwnWindow();
  useEffect(() => {
    showTitle(win, windowTitle);
  }, [win, windowTitle]);
  return (
    <div className="flex h-screen flex-col bg-rim-void text-rim-text">
      <TitleBar label={id ?? undefined} title={title} detail={detail} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SurfaceErrorBoundary surface={surface}>{children}</SurfaceErrorBoundary>
      </main>
      <ToastContainer />
    </div>
  );
}

/** Sets a window's document title, which the desktop app puts on the window. */
function showTitle(win: Window, title: string): void {
  win.document.title = title;
}
