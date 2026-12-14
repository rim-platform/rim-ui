import { ToggleSwitch } from "../../settings/components/ToggleSwitch";
import { useStatusBarPrefsStore } from "../../../shell/state/useStatusBarPrefsStore";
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
      <StatusBarRow />
      <KeyboardSettings />
    </div>
  );
}

/** The switch for the keyboard status in the status bar. */
function StatusBarRow() {
  const show = useStatusBarPrefsStore((s) => s.showKeyboardStatus);
  const setShow = useStatusBarPrefsStore((s) => s.setShowKeyboardStatus);
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-rim-text">Show keyboard status</p>
        <p className="text-xs text-rim-text-muted">
          NAVIGATE or COMPOSE and the shortcut context in the status bar.
        </p>
      </div>
      <ToggleSwitch checked={show} onChange={setShow} label="Show keyboard status" />
    </div>
  );
}
