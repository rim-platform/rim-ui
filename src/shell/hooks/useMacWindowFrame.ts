import { useRuntime } from "../../core/runtime/RuntimeProvider";

/**
 * Whether the page fills the macOS desktop window, whose own close, minimize and zoom buttons
 * sit over the page's top-left corner, about 78 px wide and as high as the 48 px top bar.
 *
 * @returns `true` in the desktop app on macOS, `false` on other systems and on the web.
 */
export function useMacWindowFrame(): boolean {
  const { capabilities, osType } = useRuntime();
  return capabilities.customTitleBar && osType === "macos";
}
