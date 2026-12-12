import { KeybindSettings } from "./KeybindSettings";
import { KeyboardSettings } from "./KeyboardSettings";

/**
 * Settings > Keyboard & shortcuts: the person's keybinds first, then the profile of default
 * shortcuts they win over, with Vim mode and profile files under More.
 */
export function KeyboardShortcutsSettings() {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Keyboard &amp; shortcuts</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          The keys that run commands and macros on this device.
        </p>
      </div>
      <KeybindSettings />
      <KeyboardSettings />
    </div>
  );
}
