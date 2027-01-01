import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CommandDefinition } from "../types";

vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: () => new Promise(() => {}) },
}));
vi.mock("../../agent/agentAvailability", () => ({
  agentAvailable: () => true,
  commandOfferedHere: () => true,
}));

const serverCommands = vi.hoisted(() => ({
  data: [
    {
      id: "chat.list_channels",
      title: "List channels",
      description: "",
      category: "Chat",
      sourceKind: "BUILT_IN",
      executionTarget: "BACKEND",
      requiredContext: [],
      requiredCapabilities: [],
      visibleInPalette: true,
      visibleInContextMenus: false,
      keybindCapable: true,
      dangerous: false,
    } as CommandDefinition,
  ],
}));
vi.mock("../api/useCommands", () => ({
  useCommands: () => ({ data: serverCommands.data, isLoading: false }),
  useExecuteCommandMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("../../plugins/api/usePluginCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/api/usePluginCommands")>()),
  usePluginCommands: () => [],
}));
vi.mock("../../plugins/registry/palette", () => ({
  isRegistryPaletteItem: () => false,
  useRegistryPaletteItems: () => [],
}));
vi.mock("../runtime/effectiveKeybinds", () => ({ useEffectiveKeybinds: () => [] }));

import { queryClient } from "../../../core/query/queryClient";
import { useShellStore } from "../../../shell/state/useShellStore";
import type { AgentSession, AgentSessionStatus } from "../../agents/acp/agentSession";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { useCommandStore } from "../state/useCommandStore";
import { CommandPalette } from "./CommandPalette";

function running(name: string, status: AgentSessionStatus, title: string): AgentSession {
  return {
    status,
    getSnapshot: () => ({ name, title, background: [] }),
    subscribe: () => () => {},
  } as unknown as AgentSession;
}

const dialog = () => screen.queryByRole("dialog", { name: "Command palette" });
const field = () => screen.getByPlaceholderText(/Type a command|Next command/u);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-command-item]")];
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

function openPalette() {
  render(<CommandPalette />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  act(() => useCommandStore.getState().toggleCommandPalette());
}

function setSessions(sessions: Record<string, AgentSession>) {
  useRunningAgentSessionsStore.setState({ sessions });
}

beforeEach(() => {
  useShellStore.getState().reset();
  setSessions({
    a: running("Claude", "working", "Tidy the changelog"),
    b: running("Goose", "waiting", "Fix the login bug"),
  });
});

afterEach(() => {
  act(() => useCommandStore.getState().closeCommandPalette());
  setSessions({});
  queryClient.clear();
});

describe("agent sessions in the command palette", () => {
  it("lists the sessions first on an empty query, the waiting one on top", () => {
    openPalette();
    expect(rows()[0]).toHaveTextContent("Fix the login bug");
    expect(rows()[0]).toHaveTextContent("Needs you");
    expect(rows()[1]).toHaveTextContent("Tidy the changelog");
    expect(screen.getAllByText("Agent sessions")).toHaveLength(1);
    expect(rows().length).toBeGreaterThan(2);
  });

  it("finds a session by part of its title and by the agent's name", () => {
    openPalette();
    type("changel");
    expect(rows()[0]).toHaveTextContent("Tidy the changelog");
    type("goose");
    expect(rows()[0]).toHaveTextContent("Fix the login bug");
  });

  it("opens the session's page on Enter and closes", () => {
    openPalette();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key: "b" });
    expect(dialog()).toBeNull();
  });

  it("keeps the rows in place when a session ends while the palette is open", () => {
    openPalette();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    const before = rows().map((row) => row.textContent);
    act(() => setSessions({ a: running("Claude", "working", "Tidy the changelog") }));
    expect(rows().map((row) => row.textContent)).toEqual(before);
    act(() => useCommandStore.getState().closeCommandPalette());
    act(() => useCommandStore.getState().toggleCommandPalette());
    expect(screen.queryByText("Fix the login bug")).toBeNull();
  });

  it("has no header without a session", () => {
    setSessions({});
    openPalette();
    expect(screen.queryByText("Agent sessions")).toBeNull();
    expect(rows().length).toBeGreaterThan(0);
  });

  it("offers none after a pipe", () => {
    openPalette();
    type("chat.list_channels|");
    expect(screen.queryByText("Fix the login bug")).toBeNull();
    expect(screen.queryByText("Agent sessions")).toBeNull();
  });
});
