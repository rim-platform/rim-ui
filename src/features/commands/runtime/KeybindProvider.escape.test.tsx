import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => "desktop",
}));
vi.mock("../../../core/runtime/RuntimeProvider", () => ({
  useRuntime: () => ({ capabilities: { deviceLocalKeybinds: true } }),
}));
vi.mock("../api/useKeybinds", () => ({
  useResolvedKeybinds: vi.fn(() => ({ data: [] })),
}));
vi.mock("../api/useCommands", () => ({
  // The command lists are still loading, so a keybind runs this app's own command.
  useCommands: vi.fn(() => ({ data: undefined })),
  useExecuteCommandMutation: vi.fn(() => ({ mutateAsync: vi.fn() })),
}));
vi.mock("../../../shared/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { useShellStore } from "../../../shell/state/useShellStore";
import { AgentSession, type AgentSessionStatus } from "../../agents/acp/agentSession";
import { SessionRenameField } from "../../agents/components/sessions/SessionRename";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { useNotificationsPanelStore } from "../../notifications/state/useNotificationsPanelStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { useDeviceKeybindStore } from "../state/useDeviceKeybindStore";
import { useKeybindProfileStore } from "../state/useKeybindProfileStore";
import { KeybindProvider } from "./KeybindProvider";

const PAGE = { kind: "agent-session", key: "s1" } as const;

/** The session of the page shown, at a status a test changes. */
let status: AgentSessionStatus;
let cancel: ReturnType<typeof vi.spyOn>;
let now = 0;

function press(init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void target.dispatchEvent(event));
  return event;
}

const surface = () => useShellStore.getState().mainSurface;

/** Lets a command that was dispatched run. */
async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

function setVim(vimMode: boolean) {
  useKeybindProfileStore.setState((state) => ({ profile: { ...state.profile, vimMode } }));
}

function show(children: React.ReactNode = <div />) {
  render(<KeybindProvider>{children}</KeybindProvider>);
}

describe("Escape on an agent session's page", () => {
  beforeEach(() => {
    now += 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    status = "working";
    const session = new AgentSession();
    vi.spyOn(session, "status", "get").mockImplementation(() => status);
    cancel = vi.spyOn(session, "cancel").mockResolvedValue();
    useRunningAgentSessionsStore.setState({ sessions: { s1: session } });
    useShellStore.getState().setMainSurface(PAGE);
    useDeviceKeybindStore.setState({ keybinds: [] });
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
  });

  afterEach(() => {
    setVim(false);
    useRunningAgentSessionsStore.setState({ sessions: {} });
    useNotificationsPanelStore.getState().setOpen(false);
    useWorkspaceStore.setState({ workspaceId: null });
    useShellStore.getState().reset();
    vi.restoreAllMocks();
  });

  it.each(["working", "waiting"] as const)(
    "cancels the turn while %s and keeps the page and zen mode",
    async (running) => {
      status = running;
      useShellStore.setState({ zenMode: true });
      const later = vi.fn();
      document.addEventListener("keydown", later, true);
      show();
      const event = press();
      await settle();
      document.removeEventListener("keydown", later, true);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(surface()).toEqual(PAGE);
      expect(event.defaultPrevented).toBe(true);
      expect(later).not.toHaveBeenCalled();
    },
  );

  it("leaves the page when no turn runs", async () => {
    status = "ready";
    show();
    press();
    await settle();
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual({ kind: "conversation" });
  });

  it("does nothing on a second press within a second, and leaves on a later one", async () => {
    show();
    press();
    await settle();
    status = "ready";
    now += 900;
    press();
    await settle();
    expect(surface()).toEqual(PAGE);
    now += 200;
    press();
    await settle();
    expect(surface()).toEqual({ kind: "conversation" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("consumes a held key, also after the turn ended", async () => {
    show();
    press();
    await settle();
    expect(press({ repeat: true }).defaultPrevented).toBe(true);
    status = "ready";
    now += 5000;
    expect(press({ repeat: true }).defaultPrevented).toBe(true);
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(surface()).toEqual(PAGE);
  });

  it("closes the notifications in front and doesn't cancel", async () => {
    useWorkspaceStore.setState({ workspaceId: "ws-1" });
    useNotificationsPanelStore.getState().setOpen(true);
    show();
    press();
    await settle();
    expect(useNotificationsPanelStore.getState().open).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual(PAGE);
  });

  it("does nothing under a dialog", async () => {
    show(<div role="dialog" aria-modal="true" />);
    press();
    await settle();
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual(PAGE);
  });

  it("stays with the rename field", async () => {
    const onCancel = vi.fn();
    show(<SessionRenameField value="Name" onSave={vi.fn()} onCancel={onCancel} />);
    press({}, document.activeElement ?? document.body);
    await settle();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual(PAGE);
  });

  it("doesn't cancel while an input method composes", async () => {
    show();
    press({ isComposing: true });
    await settle();
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual(PAGE);
  });

  it("leaves the page on another key bound to Close panel", async () => {
    useDeviceKeybindStore
      .getState()
      .add({ keystroke: "Ctrl+Alt+W", commandId: "workspace.close_panel", context: "GLOBAL" });
    show();
    press({ key: "w", ctrlKey: true, altKey: true });
    await settle();
    expect(cancel).not.toHaveBeenCalled();
    expect(surface()).toEqual({ kind: "conversation" });
  });

  it("first leaves the prompt field in Vim mode, then cancels", async () => {
    setVim(true);
    show(<textarea aria-label="Prompt" />);
    const field = document.querySelector("textarea")!;
    field.focus();
    press({}, field);
    await settle();
    expect(cancel).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(field);
    press();
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(surface()).toEqual(PAGE);
  });

  it("cancels from the prompt field with Vim mode off", async () => {
    show(<textarea aria-label="Prompt" />);
    const field = document.querySelector("textarea")!;
    field.focus();
    press({}, field);
    await settle();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field);
  });
});
