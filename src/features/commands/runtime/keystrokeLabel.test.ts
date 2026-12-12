import { describe, expect, it } from "vitest";

import { keystrokeLabel } from "./keystrokeLabel";

describe("keystrokeLabel", () => {
  it.each(["windows", "linux", "unknown"] as const)(
    "leaves the keystroke as stored on %s",
    (os) => {
      expect(keystrokeLabel("Ctrl+Shift+F", os)).toBe("Ctrl+Shift+F");
      expect(keystrokeLabel("Ctrl++", os)).toBe("Ctrl++");
    },
  );

  it.each([
    ["Ctrl+K", "⌘K"],
    ["Ctrl+Shift+F", "⇧⌘F"],
    ["Ctrl+Alt+S", "⌥⌘S"],
    ["Alt+Shift+Ctrl+x", "⌥⇧⌘X"],
    ["Meta+K", "⌘K"],
    ["Ctrl+Meta+K", "⌘K"],
    ["Ctrl+Enter", "⌘↩"],
    ["Ctrl+ArrowLeft", "⌘←"],
    ["Ctrl+ArrowRight", "⌘→"],
    ["Ctrl+ArrowUp", "⌘↑"],
    ["Ctrl+ArrowDown", "⌘↓"],
    ["Ctrl+Backspace", "⌘⌫"],
    ["Ctrl+Delete", "⌘⌦"],
    ["Ctrl+Tab", "⌘⇥"],
    ["Escape", "Escape"],
    ["Esc", "Esc"],
    ["Ctrl+F5", "⌘F5"],
    ["Ctrl+PageDown", "⌘PageDown"],
    ["Ctrl+/", "⌘/"],
    ["Ctrl++", "⌘+"],
    ["?", "?"],
    ["Enter", "↩"],
  ])("writes %s as %s on macOS", (stored, shown) => {
    expect(keystrokeLabel(stored, "macos")).toBe(shown);
  });
});
