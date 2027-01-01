import type { ReactNode } from "react";

import { cn } from "../../shared/ui/cn";
import { WindowControls } from "../../shared/ui/WindowControls";
import { useMacWindowFrame } from "../hooks/useMacWindowFrame";

interface TitleBarProps {
  /** The label of the window it belongs to; the main one when left out. */
  label?: string;
  /** What the window shows, for a window that names it in its bar. */
  title?: string;
  /** The line under the title. */
  detail?: ReactNode;
}

/**
 * The plain title bar of the desktop app's own window frame, for the screens without the top
 * bar. It drags the window. On macOS it is as high as the top bar and leaves its left end to the
 * system's window buttons; elsewhere it is 32 px high with the window controls at its right. With
 * a title it is as high as the top bar everywhere.
 */
export function TitleBar({ label, title, detail }: TitleBarProps) {
  const mac = useMacWindowFrame();
  const named = title !== undefined;

  return (
    <div
      data-tauri-drag-region
      className={cn(
        "flex shrink-0 items-center justify-end border-b border-rim-line bg-rim-void",
        mac || named ? "h-12" : "h-8",
      )}
    >
      {mac && (
        <div
          data-tauri-drag-region
          data-testid="window-buttons-inset"
          className={cn("h-full w-[78px] shrink-0", !named && "mr-auto")}
        />
      )}
      {named && (
        <div
          data-tauri-drag-region="deep"
          className={cn("min-w-0 flex-1 cursor-default select-none pr-2", !mac && "pl-4")}
        >
          <h1 className="truncate text-sm font-medium text-rim-text">{title}</h1>
          {detail && <p className="truncate text-xs text-rim-text-muted">{detail}</p>}
        </div>
      )}
      {!mac && <WindowControls label={label} />}
    </div>
  );
}
