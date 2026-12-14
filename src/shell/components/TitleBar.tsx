import { cn } from "../../shared/ui/cn";
import { WindowControls } from "../../shared/ui/WindowControls";
import { useMacWindowFrame } from "../hooks/useMacWindowFrame";

/**
 * The plain title bar of the desktop app's own window frame, for the screens without the top
 * bar. It drags the window. On macOS it is as high as the top bar and leaves its left end to the
 * system's window buttons; elsewhere it is 32 px high with the window controls at its right.
 */
export function TitleBar() {
  const mac = useMacWindowFrame();

  return (
    <div
      data-tauri-drag-region
      className={cn(
        "flex shrink-0 items-center justify-end border-b border-rim-line bg-rim-void",
        mac ? "h-12" : "h-8",
      )}
    >
      {mac ? (
        <div
          data-tauri-drag-region
          data-testid="window-buttons-inset"
          className="mr-auto h-full w-[78px] shrink-0"
        />
      ) : (
        <WindowControls />
      )}
    </div>
  );
}
