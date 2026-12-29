import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";

// ─── Lean mocks: the provider only needs its keybinds and the dispatcher ──────

vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({ capabilities: { deviceLocalKeybinds: true } }),
}));

// The agent's commands are offered as in the desktop app, or as on the web when a test says so.
const app = vi.hoisted(() => ({ web: false }));
vi.mock("../../agent/agentAvailability", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../agent/agentAvailability")>();
  return {
    ...actual,
    agentAvailable: () => !app.web,
    commandOfferedHere: (id: string) => !app.web || actual.commandOfferedHere(id),
  };
});

vi.mock("../api/useKeybinds", () => ({
  useResolvedKeybinds: vi.fn(() => ({ data: [] })),
}));

vi.mock("../api/useCommands", () => ({
  // The command lists are still loading, so a keybind runs through its stand-in command.
  useCommands: vi.fn(() => ({ data: undefined })),
  useExecuteCommandMutation: vi.fn(() => ({ mutateAsync: vi.fn() })),
}));

vi.mock("./commandDispatcher", () => ({
  dispatchCommand: vi.fn(),
  hasLocalHandler: (id: string) =>
    [
      "chat.mark_all_as_read",
      "workspace.toggle_agent_session",
      "workspace.open_agent_sessions_menu",
    ].includes(id),
  isLocalActionResult: (result: { payload: unknown } | null) =>
    (result?.payload as { local?: boolean } | null)?.local === true,
}));

vi.mock("../../../shared/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("../../../shell/state/useShellStore", () => {
  const state = {
    focusedSurface: null,
    isThreadOpen: false,
    mainSurface: { kind: "conversation" },
    activePluginPanel: null,
    selectedConversationId: null,
  };
  const useShellStore = (selector: (s: typeof state) => unknown) => selector(state);
  useShellStore.getState = () => state;
  return { useShellStore };
});

vi.mock("../../workspaces/state/useWorkspaceStore", () => {
  const state = { workspaceId: "ws-1" };
  const useWorkspaceStore = (selector: (s: typeof state) => unknown) => selector(state);
  useWorkspaceStore.getState = () => state;
  return { useWorkspaceStore };
});

vi.mock("../state/useCommandStore", () => ({
  useCommandStore: { getState: () => ({ isCommandPaletteOpen: false }) },
}));

vi.mock("../../messages/state/useSearchOverlayStore", () => ({
  useSearchOverlayStore: { getState: () => ({ isOpen: false }) },
}));

vi.mock("../../agent/state/useAgentStore", () => ({
  useAgentStore: { getState: () => ({ isOpen: false }) },
}));

vi.mock("../../plugins/runtime/pluginCommandInfo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/runtime/pluginCommandInfo")>()),
  findPluginCommand: vi.fn((id: string) =>
    id === REFRESH
      ? {
          id: "refresh",
          qualified_id: REFRESH,
          title: "Refresh pods",
          description: "",
          keybind_capable: true,
          dangerous: false,
          ai_callable: true,
          arguments: [],
          pluginName: "Kubernetes Pods",
        }
      : null,
  ),
}));

import { KeybindProvider } from "./KeybindProvider";
import { dispatchCommand } from "./commandDispatcher";
import { useDeviceKeybindStore } from "../state/useDeviceKeybindStore";
import { useCommands } from "../api/useCommands";
import { toast } from "../../../shared/toast";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useMemberDirectoryStore } from "../../workspaces/state/useMemberDirectoryStore";
import { trackOpenDialog } from "../../../shared/ui/hostDialogs";
import { useConfirmationModalStore } from "../../agent/state/confirmationModalStore";
import { useAgentApprovalWarningStore } from "../../agents/state/useAgentApprovalWarningStore";
import { OverlayPanel } from "../../../shell/components/OverlayPanel";
import { SettingsSearch } from "../../settings/components/SettingsSearch";
import { SETTINGS_TABS } from "../../settings/settingsTabs";

const REFRESH = "plugin.chat.rim.k8s-pods.refresh";

function pressCtrlAltP() {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "p", ctrlKey: true, altKey: true, bubbles: true }),
  );
}

describe("KeybindProvider with a plugin command bound on this device", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDeviceKeybindStore.setState({ keybinds: [] });
    useDeviceKeybindStore
      .getState()
      .add({ keystroke: "Ctrl+Alt+P", commandId: REFRESH, context: "GLOBAL" });
  });

  it("runs the plugin command from the key and shows its answer", async () => {
    vi.mocked(dispatchCommand).mockResolvedValue({
      status: "SUCCESS",
      message: "3 pods in shop (kind-dev)",
      payload: { pods: [] },
      followUpCommands: [],
    });
    render(
      <KeybindProvider>
        <div />
      </KeybindProvider>,
    );
    pressCtrlAltP();

    expect(dispatchCommand).toHaveBeenCalledTimes(1);
    const [command] = vi.mocked(dispatchCommand).mock.calls[0];
    expect(command).toMatchObject({
      id: REFRESH,
      title: "Refresh pods",
      sourceKind: "PLUGIN",
      executionTarget: "DESKTOP_LOCAL",
    });
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Refresh pods: 3 pods in shop (kind-dev)"),
    );
  });

  it("shows what a local command says when its key runs it", async () => {
    vi.mocked(useCommands).mockReturnValueOnce({
      data: [{ id: "chat.mark_all_as_read", title: "Mark all as read" }],
    } as never);
    useDeviceKeybindStore
      .getState()
      .add({ keystroke: "Ctrl+Shift+M", commandId: "chat.mark_all_as_read", context: "GLOBAL" });
    vi.mocked(dispatchCommand).mockResolvedValue({
      status: "SUCCESS",
      message: "All conversations marked as read",
      payload: null,
      followUpCommands: [],
    });
    render(
      <KeybindProvider>
        <div />
      </KeybindProvider>,
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "M", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Mark all as read: All conversations marked as read.",
      ),
    );
  });

  it("does nothing for a binding the user turned off", () => {
    const [kb] = useDeviceKeybindStore.getState().keybinds;
    useDeviceKeybindStore.getState().update(kb.id, { isEnabled: false });
    render(
      <KeybindProvider>
        <div />
      </KeybindProvider>,
    );
    pressCtrlAltP();
    expect(dispatchCommand).not.toHaveBeenCalled();
  });
});

describe("KeybindProvider with a plugin panel bound on this device", () => {
  const POD_PANEL = "workspace.open_plugin_panel.chat.rim.k8s-pods/pods";

  beforeEach(() => {
    vi.clearAllMocks();
    useDeviceKeybindStore.setState({ keybinds: [] });
    useDeviceKeybindStore
      .getState()
      .add({ keystroke: "Ctrl+Alt+P", commandId: POD_PANEL, context: "GLOBAL" });
  });

  it("opens the panel quietly", async () => {
    vi.mocked(dispatchCommand).mockResolvedValue({
      status: "SUCCESS",
      message: "",
      payload: null,
      followUpCommands: [],
    });
    render(
      <KeybindProvider>
        <div />
      </KeybindProvider>,
    );
    pressCtrlAltP();

    expect(dispatchCommand).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dispatchCommand).mock.calls[0][0]).toMatchObject({
      id: POD_PANEL,
      executionTarget: "DESKTOP_LOCAL",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says why a panel could not open", async () => {
    vi.mocked(dispatchCommand).mockResolvedValue({
      status: "ERROR",
      message: "The plugin with this panel is not running",
      payload: null,
      followUpCommands: [],
    });
    render(
      <KeybindProvider>
        <div />
      </KeybindProvider>,
    );
    pressCtrlAltP();

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("The plugin with this panel is not running"),
    );
  });
});

describe("KeybindProvider and the agent session keys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    app.web = false;
    useDeviceKeybindStore.setState({ keybinds: [] });
    vi.mocked(dispatchCommand).mockResolvedValue(null);
  });

  function press(shift: boolean, repeat = false): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {
      key: shift ? "J" : "j",
      ctrlKey: true,
      shiftKey: shift,
      repeat,
      bubbles: true,
      cancelable: true,
    });
    const field = document.querySelector("textarea")!;
    field.dispatchEvent(event);
    return event;
  }

  function renderField() {
    render(
      <KeybindProvider>
        <textarea />
      </KeybindProvider>,
    );
  }

  it("runs the switch from inside a text field", () => {
    renderField();
    expect(press(false).defaultPrevented).toBe(true);
    expect(vi.mocked(dispatchCommand).mock.calls.map(([command]) => command.id)).toEqual([
      "workspace.toggle_agent_session",
    ]);
  });

  it("runs once while the key is held", () => {
    renderField();
    for (const shift of [false, true]) {
      press(shift);
      expect(press(shift, true).defaultPrevented).toBe(true);
      press(shift, true);
    }
    expect(vi.mocked(dispatchCommand).mock.calls.map(([command]) => command.id)).toEqual([
      "workspace.toggle_agent_session",
      "workspace.open_agent_sessions_menu",
    ]);
  });

  it("takes neither key on the web", () => {
    app.web = true;
    renderField();
    expect(press(false).defaultPrevented).toBe(false);
    expect(press(true).defaultPrevented).toBe(false);
    expect(dispatchCommand).not.toHaveBeenCalled();
    app.web = false;
  });
});

describe("KeybindProvider with the default profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDeviceKeybindStore.setState({ keybinds: [] });
    vi.mocked(dispatchCommand).mockResolvedValue(null);
  });

  function renderWith(children: React.ReactNode) {
    return render(<KeybindProvider>{children}</KeybindProvider>);
  }

  function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function dispatched(): string[] {
    return vi.mocked(dispatchCommand).mock.calls.map(([command]) => command.id);
  }

  it("opens the shortcuts panel on ? and Ctrl+/ outside a text field", () => {
    renderWith(<button>x</button>);
    press(document.body, "?", { shiftKey: true });
    press(document.body, "/", { ctrlKey: true });
    expect(dispatched()).toEqual(["workspace.show_shortcuts", "workspace.show_shortcuts"]);
  });

  it("lets a text field keep the characters typed into it, ? included", () => {
    const { getByRole } = renderWith(<textarea aria-label="composer" />);
    const field = getByRole("textbox");
    field.focus();
    const event = press(field, "?", { shiftKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(dispatchCommand).not.toHaveBeenCalled();
  });

  it("leaves word jumps and redo to a text field", () => {
    const { getByRole } = renderWith(<input aria-label="field" />);
    const field = getByRole("textbox");
    field.focus();
    expect(press(field, "ArrowLeft", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(field, "z", { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(dispatchCommand).not.toHaveBeenCalled();
  });

  it("still runs a modifier shortcut from inside a text field", () => {
    const { getByRole } = renderWith(<input aria-label="field" />);
    const field = getByRole("textbox");
    field.focus();
    expect(press(field, "k", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dispatched()).toEqual(["workspace.open_command_palette"]);
  });

  it("runs the pane commands on Ctrl+arrows outside a text field", () => {
    renderWith(<div />);
    press(document.body, "ArrowLeft", { ctrlKey: true });
    press(document.body, "ArrowRight", { ctrlKey: true });
    expect(dispatched()).toEqual([
      "workspace.navigate_panel_left",
      "workspace.navigate_panel_right",
    ]);
  });

  it("Alt+ArrowLeft goes back from a DM opened in a workspace", () => {
    const { getByRole } = renderWith(<textarea aria-label="composer" />);
    press(document.body, "ArrowLeft", { altKey: true });
    const field = getByRole("textbox");
    field.focus();
    expect(press(field, "ArrowLeft", { altKey: true }).defaultPrevented).toBe(true);
    expect(dispatched()).toEqual(["workspace.back_to_workspace", "workspace.back_to_workspace"]);
  });

  it("on macOS Alt+ArrowLeft in a text field stays with the field", () => {
    const userAgent = vi
      .spyOn(navigator, "userAgent", "get")
      .mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15");
    try {
      const { getByRole } = renderWith(<textarea aria-label="composer" />);
      const field = getByRole("textbox");
      field.focus();
      expect(press(field, "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
      expect(press(field, "ArrowRight", { altKey: true, shiftKey: true }).defaultPrevented).toBe(
        false,
      );
      expect(dispatchCommand).not.toHaveBeenCalled();
      press(document.body, "ArrowLeft", { altKey: true });
      expect(dispatched()).toEqual(["workspace.back_to_workspace"]);
    } finally {
      userAgent.mockRestore();
    }
  });

  it("matches a two-modifier default however the modifiers were written", () => {
    renderWith(<div />);
    press(document.body, "ArrowDown", { altKey: true, shiftKey: true });
    expect(dispatched()).toEqual(["workspace.next_unread_channel"]);
  });

  it("leaves Escape to an open dialog instead of closing the surface behind it", () => {
    const shell = useShellStore.getState() as unknown as { mainSurface: { kind: string } };
    shell.mainSurface = { kind: "settings" };
    try {
      const { rerender } = renderWith(<div role="dialog" aria-label="Delete keybind?" />);
      press(document.body, "Escape");
      expect(dispatchCommand).not.toHaveBeenCalled();

      rerender(
        <KeybindProvider>
          <div />
        </KeybindProvider>,
      );
      press(document.body, "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      shell.mainSurface = { kind: "conversation" };
    }
  });

  it("closes a thread overlay on Escape pressed outside it", () => {
    const shell = useShellStore.getState() as unknown as { isThreadOpen: boolean };
    shell.isThreadOpen = true;
    try {
      const { getByRole } = renderWith(
        <>
          <textarea aria-label="composer" />
          <OverlayPanel label="Thread" onClose={() => {}}>
            <div />
          </OverlayPanel>
        </>,
      );
      const composer = getByRole("textbox", { name: "composer" });
      composer.focus();
      press(composer, "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      shell.isThreadOpen = false;
    }
  });

  it("closes the workspace members list on Escape", () => {
    useMemberDirectoryStore.setState({ open: true });
    try {
      renderWith(<div />);
      press(document.body, "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      useMemberDirectoryStore.setState({ open: false });
    }
  });

  it("closes a side plugin panel on Escape", () => {
    const shell = useShellStore.getState() as unknown as { activePluginPanel: unknown };
    shell.activePluginPanel = { pluginId: "p", panelId: "x", slot: "tool_panel" };
    try {
      renderWith(<div />);
      press(document.body, "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      shell.activePluginPanel = null;
    }
  });

  it("runs no keybind for a key pressed in a keystroke recorder", () => {
    const { getByRole } = renderWith(<input aria-label="keys" data-keystroke-recorder="" />);
    const field = getByRole("textbox");
    field.focus();

    expect(press(field, "k", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(dispatchCommand).not.toHaveBeenCalled();
  });

  it("runs no keybind, Ctrl+K included, while a host dialog is open", () => {
    renderWith(<button>x</button>);
    const release = trackOpenDialog();
    try {
      press(document.body, "k", { ctrlKey: true });
      press(document.body, "?", { shiftKey: true });
      expect(dispatched()).toEqual([]);
    } finally {
      release();
    }
    press(document.body, "k", { ctrlKey: true });
    expect(dispatched()).toEqual(["workspace.open_command_palette"]);
  });

  it("runs a keybind answering the agent the open dialog asks about, and no other", () => {
    useDeviceKeybindStore.setState({ keybinds: [] });
    useDeviceKeybindStore
      .getState()
      .add({ keystroke: "Ctrl+Alt+A", commandId: "agents.approve_request", context: "GLOBAL" });
    renderWith(<button>x</button>);
    void useConfirmationModalStore.getState().open({
      initiator: "agent",
      commandId: "chat.post_message",
      toolName: "send a message",
      args: {},
      token: "token-1",
      argsHash: "",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const release = trackOpenDialog();
    try {
      press(document.body, "k", { ctrlKey: true });
      press(document.body, "a", { ctrlKey: true, altKey: true });
      expect(dispatched()).toEqual(["agents.approve_request"]);
      // Once the warning is open, the key waits like every other.
      useAgentApprovalWarningStore.getState().show({ kind: "request", token: "token-1" });
      press(document.body, "a", { ctrlKey: true, altKey: true });
      expect(dispatched()).toEqual(["agents.approve_request"]);
    } finally {
      release();
      useAgentApprovalWarningStore.setState({ warning: null });
      useConfirmationModalStore.getState().reset();
    }
  });

  it("leaves a key pressed in a host dialog to the dialog", () => {
    renderWith(<button>x</button>);
    const release = trackOpenDialog();
    try {
      expect(press(document.body, "k", { ctrlKey: true }).defaultPrevented).toBe(false);
    } finally {
      release();
    }
  });

  it("leaves Escape to a composer whose suggestion list is open", () => {
    const shell = useShellStore.getState() as unknown as { isThreadOpen: boolean };
    shell.isThreadOpen = true;
    try {
      const { getByRole, rerender } = renderWith(
        <textarea aria-label="composer" data-suggestions-open="true" />,
      );
      getByRole("textbox").focus();
      press(getByRole("textbox"), "Escape");
      expect(dispatchCommand).not.toHaveBeenCalled();

      rerender(
        <KeybindProvider>
          <textarea aria-label="composer" />
        </KeybindProvider>,
      );
      getByRole("textbox").focus();
      press(getByRole("textbox"), "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      shell.isThreadOpen = false;
    }
  });

  it("leaves Escape to an inline prompt that answers it, instead of closing the page", () => {
    const shell = useShellStore.getState() as unknown as { mainSurface: { kind: string } };
    shell.mainSurface = { kind: "settings" };
    try {
      const { getByRole } = renderWith(
        <div role="group" aria-label="Import profile" data-owns-escape="">
          <button>Merge</button>
        </div>,
      );
      const button = getByRole("button", { name: "Merge" });
      button.focus();
      expect(press(button, "Escape").defaultPrevented).toBe(false);
      expect(dispatchCommand).not.toHaveBeenCalled();
    } finally {
      shell.mainSurface = { kind: "conversation" };
    }
  });
  it("clears the Settings search with Escape and closes Settings only once it is empty", () => {
    const shell = useShellStore.getState() as unknown as { mainSurface: { kind: string } };
    shell.mainSurface = { kind: "settings" };
    try {
      const { getByRole } = renderWith(<SettingsSearch visibleTabs={SETTINGS_TABS} />);
      const input = getByRole("combobox", { name: "Search settings" }) as HTMLInputElement;
      input.focus();
      fireEvent.change(input, { target: { value: "clock" } });
      let event!: KeyboardEvent;
      act(() => {
        event = press(input, "Escape");
      });
      expect(event.defaultPrevented).toBe(true);
      expect(dispatchCommand).not.toHaveBeenCalled();
      expect(input.value).toBe("");

      press(input, "Escape");
      expect(dispatched()).toEqual(["workspace.close_panel"]);
    } finally {
      shell.mainSurface = { kind: "conversation" };
    }
  });
});
