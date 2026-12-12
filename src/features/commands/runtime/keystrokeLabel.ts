import { detectOs, type OsType } from "../../../core/runtime/runtime";

const MAC_MODIFIER_ORDER = ["Alt", "Shift", "Ctrl", "Meta"] as const;

const MAC_MODIFIER_SYMBOLS: Record<string, string> = {
  Ctrl: "⌘",
  Meta: "⌘",
  Alt: "⌥",
  Shift: "⇧",
};

const MAC_KEY_SYMBOLS: Record<string, string> = {
  Enter: "↩",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Backspace: "⌫",
  Delete: "⌦",
  Tab: "⇥",
};

/**
 * A stored keystroke as this platform writes it. Stored keystrokes read "Ctrl+Shift+F" on every
 * platform; macOS shows them with its symbols, "⇧⌘F", and treats Ctrl and Meta alike, as the
 * keybind engine does. Only the text shown changes, never the stored value.
 */
export function keystrokeLabel(keystroke: string, os: OsType = detectOs()): string {
  if (os !== "macos") return keystroke;
  const cut = keystroke.endsWith("++") ? keystroke.length - 1 : keystroke.lastIndexOf("+") + 1;
  const key = keystroke.slice(cut);
  if (!key) return keystroke;
  const modifiers = new Set(
    keystroke
      .slice(0, cut)
      .split("+")
      .filter((part) => part !== ""),
  );
  // Ctrl and Meta both show as the command key, once.
  const symbols = new Set<string>();
  for (const modifier of MAC_MODIFIER_ORDER) {
    if (modifiers.has(modifier)) symbols.add(MAC_MODIFIER_SYMBOLS[modifier]);
  }
  for (const modifier of modifiers) {
    if (!(modifier in MAC_MODIFIER_SYMBOLS)) symbols.add(modifier);
  }
  const shown = MAC_KEY_SYMBOLS[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  return [...symbols, shown].join("");
}
