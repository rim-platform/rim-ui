import { useRef, type MouseEvent } from "react";

import { appWindow } from "../../shared/utils/appWindow";
import { useMacWindowFrame } from "./useMacWindowFrame";

/** What in a title bar takes the mouse itself. */
const CLICKABLE = "a, button, input, select, textarea, [role='button']";

const LEFT_BUTTON = 0;

/**
 * Starts moving the window labelled `label`, which follows the mouse until its button is up. It
 * asks without looking the window up first, as the button has to be down still when the move
 * starts.
 */
async function startMoving(label: string): Promise<void> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("plugin:window|start_dragging", { label });
  } catch (e) {
    console.error("useWindowDrag: startDragging failed", e);
  }
}

async function toggleMaximized(label: string): Promise<void> {
  try {
    await (await appWindow(label))?.toggleMaximize();
  } catch (e) {
    console.error("useWindowDrag: toggleMaximize failed", e);
  }
}

/**
 * Mouse handlers for the title bar of a small window: dragging it moves the window and a
 * double-click maximizes it, on macOS once the button is up where it went down. They name the
 * window, because `data-tauri-drag-region` in a small window moves the main one on Windows and macOS.
 *
 * @param label - The label of the window; the main one when left out, which needs no handlers.
 */
export function useWindowDrag(label: string | undefined) {
  const mac = useMacWindowFrame();
  const secondPress = useRef<{ x: number; y: number } | null>(null);
  if (label === undefined) return {};

  /** Whether the event is the left button on the bar itself. */
  const isOnBar = (event: MouseEvent) =>
    event.button === LEFT_BUTTON && !(event.target as Element).closest(CLICKABLE);

  return {
    onMouseDown: (event: MouseEvent) => {
      secondPress.current = null;
      if (!isOnBar(event) || event.detail < 1 || event.detail > 2) return;
      if (event.detail === 2 && mac) {
        secondPress.current = { x: event.clientX, y: event.clientY };
        return;
      }
      event.preventDefault();
      void (event.detail === 2 ? toggleMaximized(label) : startMoving(label));
    },
    onMouseUp: (event: MouseEvent) => {
      const pressed = secondPress.current;
      secondPress.current = null;
      if (!pressed || !isOnBar(event)) return;
      if (event.clientX === pressed.x && event.clientY === pressed.y) void toggleMaximized(label);
    },
  };
}
