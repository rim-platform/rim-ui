import { useEffectiveKeybinds } from "../runtime/effectiveKeybinds";

/**
 * The keystroke that runs `commandId` on this device, from the keybinds in force, the app's own
 * defaults included.
 *
 * @returns The first enabled binding without preset arguments, as stored, one that works
 *   everywhere before one for a single place, or `null`.
 */
export function useBoundKeystroke(commandId: string): string | null {
  const keybinds = useEffectiveKeybinds();
  const bound = keybinds.filter(
    (keybind) => keybind.commandId === commandId && keybind.isEnabled && !keybind.presetArgs,
  );
  return (bound.find((keybind) => keybind.context === "GLOBAL") ?? bound[0])?.keystroke ?? null;
}
