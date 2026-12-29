import { useEffectiveKeybinds } from "../runtime/effectiveKeybinds";

/**
 * The keystroke that runs `commandId` on this device, from the keybinds in force, the app's own
 * defaults included.
 *
 * @returns The first enabled binding without preset arguments, as stored, or `null`.
 */
export function useBoundKeystroke(commandId: string): string | null {
  const keybinds = useEffectiveKeybinds();
  const bound = keybinds.find(
    (keybind) => keybind.commandId === commandId && keybind.isEnabled && !keybind.presetArgs,
  );
  return bound?.keystroke ?? null;
}
