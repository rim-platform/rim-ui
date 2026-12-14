import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({ platform: "web" }),
}));
vi.mock("./KeybindSettings", () => ({
  KeybindSettings: () => <section data-testid="keybinds">Keybinds list</section>,
}));

import { useKeybindProfileStore } from "../state/useKeybindProfileStore";
import { KeyboardShortcutsSettings } from "./KeyboardShortcutsSettings";

describe("KeyboardShortcutsSettings", () => {
  it("puts the keybinds first, then the profile, and Vim mode and profile files under More", async () => {
    const user = userEvent.setup();
    useKeybindProfileStore.getState().selectBuiltIn("minimal");
    const { container } = render(<KeyboardShortcutsSettings />);

    expect(screen.getByRole("heading", { name: "Keyboard & shortcuts" })).toBeInTheDocument();
    const keybinds = screen.getByTestId("keybinds");
    const profile = screen.getByRole("group", { name: /Profile/ });
    expect(keybinds.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    const more = screen.getByText("More").closest("details")!;
    expect(more).not.toHaveAttribute("open");
    expect(container.querySelectorAll("details")).toHaveLength(1);
    expect(within(more).getByRole("switch", { name: "Vim mode" })).toBeInTheDocument();
    expect(within(more).getByRole("button", { name: "Export profile" })).toBeInTheDocument();
    expect(within(more).getByRole("button", { name: "Import profile" })).toBeInTheDocument();
    expect(within(more).queryByRole("button", { name: "Show shortcuts" })).toBeNull();

    await user.click(screen.getByText("More"));
    expect(more).toHaveAttribute("open");
  });
});
