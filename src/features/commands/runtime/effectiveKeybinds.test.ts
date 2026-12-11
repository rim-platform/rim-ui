import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

vi.mock("../api/useKeybinds", () => ({
  useResolvedKeybinds: vi.fn(() => ({ data: undefined })),
}));

vi.mock("../../workspaces/state/useWorkspaceStore", () => ({
  useWorkspaceStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ workspaceId: "ws-1" }),
}));

import { queryClient } from "../../../core/query/queryClient";
import { queryKeys } from "../../../core/query/keys";
import { useRelayStore } from "../../relay/state/useRelayStore";
import type { SpaceRecord } from "../../relay/state/relayDb";
import { useResolvedKeybinds } from "../api/useKeybinds";
import { BUILT_IN_PROFILES, DEFAULT_BINDINGS } from "../profiles/builtInProfiles";
import { PROFILE_FORMAT, mergeOverDefaults, type KeybindProfile } from "../profiles/keybindProfile";
import type { ResolvedKeybind } from "../types";
import {
  listedKeybinds,
  resolveEffectiveKeybinds,
  slotHolders,
  unboundCommands,
  useEffectiveKeybinds,
  useHomeAppKeybinds,
} from "./effectiveKeybinds";
import { matchKeybind } from "./keybindEngine";

function keybind(overrides: Partial<ResolvedKeybind>): ResolvedKeybind {
  return {
    id: overrides.id ?? `kb-${overrides.keystroke}`,
    keystroke: "Ctrl+K",
    commandId: "workspace.open_command_palette",
    context: "GLOBAL",
    source: "DEFAULT",
    scope: "USER",
    isEnabled: true,
    presetArgs: null,
    ...overrides,
  };
}

function profile(bindings: KeybindProfile["bindings"]): KeybindProfile {
  return {
    format: PROFILE_FORMAT,
    version: 1,
    name: "Test",
    description: "",
    vimMode: false,
    bindings,
  };
}

function commandFor(keybinds: ResolvedKeybind[], keystroke: string): string | null {
  return matchKeybind(keystroke, "GLOBAL", keybinds)?.commandId ?? null;
}

describe("resolveEffectiveKeybinds", () => {
  it("works with no server at all: the profile's bindings are in force", () => {
    const keybinds = resolveEffectiveKeybinds([], undefined, BUILT_IN_PROFILES.minimal);
    expect(commandFor(keybinds, "Ctrl+K")).toBe("workspace.open_command_palette");
    expect(commandFor(keybinds, "Escape")).toBe("workspace.close_panel");
    expect(commandFor(keybinds, "?")).toBe("workspace.show_shortcuts");
  });

  it("an imported three-binding profile keeps ? and Ctrl+/ through the merge", () => {
    const three = profile([
      { keystroke: "Ctrl+K", commandId: "workspace.open_command_palette", context: "GLOBAL" },
      { keystroke: "Ctrl+J", commandId: "workspace.open_search", context: "GLOBAL" },
      { keystroke: "Ctrl+R", commandId: null, context: "GLOBAL" },
    ]);
    const server = [keybind({ keystroke: "Ctrl+R", commandId: "workspace.cycle_recent_activity" })];
    const keybinds = resolveEffectiveKeybinds(
      [],
      server,
      mergeOverDefaults(DEFAULT_BINDINGS, three),
    );
    expect(commandFor(keybinds, "?")).toBe("workspace.show_shortcuts");
    expect(commandFor(keybinds, "Ctrl+/")).toBe("workspace.show_shortcuts");
    expect(commandFor(keybinds, "Ctrl+L")).toBe("workspace.cycle_layout_preset");
    expect(commandFor(keybinds, "Ctrl+J")).toBe("workspace.open_search");
    expect(commandFor(keybinds, "Ctrl+R")).toBeNull();
  });

  it("ranks device bindings, then the user's, then the profile, then server defaults", () => {
    const server = [
      keybind({ keystroke: "Ctrl+J", commandId: "server.default", source: "DEFAULT" }),
      keybind({ keystroke: "Ctrl+U", commandId: "server.user", source: "USER" }),
      keybind({ keystroke: "Ctrl+P", commandId: "server.default.p", source: "DEFAULT" }),
    ];
    const device = [keybind({ id: "device:1", keystroke: "Ctrl+U", commandId: "plugin.x.y" })];
    const keybinds = resolveEffectiveKeybinds(
      device,
      server,
      profile([
        { keystroke: "Ctrl+J", commandId: "profile.j", context: "GLOBAL" },
        { keystroke: "Ctrl+U", commandId: "profile.u", context: "GLOBAL" },
      ]),
    );
    expect(commandFor(keybinds, "Ctrl+U")).toBe("plugin.x.y");
    expect(commandFor(keybinds, "Ctrl+J")).toBe("profile.j");
    expect(commandFor(keybinds, "Ctrl+P")).toBe("server.default.p");
    // One binding per keystroke and context.
    expect(keybinds.filter((kb) => kb.keystroke === "Ctrl+U")).toHaveLength(1);
  });

  it("lets a profile free a keystroke the server binds by default", () => {
    const server = [keybind({ keystroke: "Ctrl+R", commandId: "workspace.cycle_recent_activity" })];
    const keybinds = resolveEffectiveKeybinds([], server, BUILT_IN_PROFILES["mouse-friendly"]);
    expect(commandFor(keybinds, "Ctrl+R")).toBeNull();
    expect(keybinds.some((kb) => kb.commandId === "")).toBe(false);
  });

  it("keeps a binding the user turned off turned off, rather than falling back to the profile", () => {
    const server = [
      keybind({ keystroke: "Ctrl+K", source: "USER", isEnabled: false, id: "user-off" }),
    ];
    const keybinds = resolveEffectiveKeybinds([], server, BUILT_IN_PROFILES.minimal);
    expect(commandFor(keybinds, "Ctrl+K")).toBeNull();
  });

  it("treats modifier order and implied Shift as the same keystroke", () => {
    const server = [
      keybind({ keystroke: "Alt+Shift+ArrowDown", commandId: "server.default", source: "DEFAULT" }),
    ];
    const keybinds = resolveEffectiveKeybinds([], server, BUILT_IN_PROFILES.minimal);
    expect(keybinds.filter((kb) => kb.commandId === "server.default")).toEqual([]);
    expect(commandFor(keybinds, "Shift+Alt+ArrowDown")).toBe("workspace.next_unread_channel");
  });
});

describe("listedKeybinds", () => {
  /** The listed rows as `source keystroke command`, for comparing. */
  function rows(keybinds: ResolvedKeybind[]): string[] {
    return keybinds.map((kb) => `${kb.source} ${kb.keystroke} ${kb.commandId}`);
  }

  it("lists the profile's defaults with the server's, once each", () => {
    const server = [
      keybind({ keystroke: "Ctrl+K", commandId: "workspace.open_command_palette" }),
      keybind({ keystroke: "Ctrl+Alt+Q", commandId: "server.only" }),
      keybind({ id: "user-u", keystroke: "Ctrl+U", commandId: "server.user", source: "USER" }),
    ];
    const device = [keybind({ id: "device:1", keystroke: "Ctrl+U", commandId: "plugin.x.y" })];
    const listed = rows(listedKeybinds(device, server, BUILT_IN_PROFILES.minimal));

    expect(listed.filter((row) => row.includes(" Ctrl+K "))).toEqual([
      "DEFAULT Ctrl+K workspace.open_command_palette",
    ]);
    expect(listed).toContain("DEFAULT Ctrl+D workspace.cycle_display_density");
    expect(listed).toContain("DEFAULT Ctrl+/ workspace.show_shortcuts");
    expect(listed).toContain("DEFAULT Ctrl+Alt+Q server.only");
    // The device's and the user's own bindings are each listed, even on the same keys.
    expect(listed.slice(0, 2)).toEqual(["DEFAULT Ctrl+U plugin.x.y", "USER Ctrl+U server.user"]);
  });

  it("hides a default whose keys a binding of the user's holds", () => {
    const server = [
      keybind({ id: "user-k", keystroke: "Ctrl+K", commandId: "server.user", source: "USER" }),
    ];
    const listed = rows(listedKeybinds([], server, BUILT_IN_PROFILES.minimal));

    expect(listed.filter((row) => row.includes(" Ctrl+K "))).toEqual(["USER Ctrl+K server.user"]);
  });

  it("lists nothing for a keystroke the profile frees", () => {
    const server = [keybind({ keystroke: "Ctrl+R", commandId: "workspace.cycle_recent_activity" })];
    const listed = listedKeybinds([], server, BUILT_IN_PROFILES["mouse-friendly"]);

    expect(listed.filter((kb) => kb.keystroke === "Ctrl+R")).toEqual([]);
    expect(listed.some((kb) => kb.commandId === "")).toBe(false);
  });

  it("keeps a turned-off binding of the user's", () => {
    const server = [
      keybind({ id: "user-off", keystroke: "Ctrl+K", source: "USER", isEnabled: false }),
    ];
    const listed = listedKeybinds([], server, BUILT_IN_PROFILES.minimal);

    expect(listed.filter((kb) => kb.keystroke === "Ctrl+K")).toEqual([server[0]]);
  });
});

describe("unboundCommands", () => {
  const userOnCtrlK = keybind({
    id: "user-k",
    keystroke: "Ctrl+K",
    commandId: "chat.mark_all_as_read",
    source: "USER",
  });

  it("lists a default's command whose keys a binding of the user's took", () => {
    const server = [keybind({ keystroke: "Ctrl+K" }), userOnCtrlK];

    expect(unboundCommands([], server, BUILT_IN_PROFILES.minimal)).toEqual([
      { commandId: "workspace.open_command_palette", context: "GLOBAL" },
    ]);
  });

  it("leaves out a command still bound on other keys, or overridden on the same keys", () => {
    const withOtherKeys = [
      keybind({ keystroke: "Ctrl+K" }),
      keybind({ id: "kb-p", keystroke: "Ctrl+P" }),
      userOnCtrlK,
    ];
    expect(unboundCommands([], withOtherKeys, BUILT_IN_PROFILES.minimal)).toEqual([]);

    const overridden = [
      keybind({ keystroke: "Ctrl+K" }),
      keybind({ id: "user-same", keystroke: "Ctrl+K", source: "USER" }),
    ];
    expect(unboundCommands([], overridden, BUILT_IN_PROFILES.minimal)).toEqual([]);
  });
});

describe("slotHolders", () => {
  it("finds the bindings on the same keys and context, however the keys are written", () => {
    const keybinds = [
      keybind({ id: "a", keystroke: "Shift+Alt+ArrowUp" }),
      keybind({ id: "b", keystroke: "Shift+Alt+ArrowUp", context: "COMPOSER" }),
      keybind({ id: "c", keystroke: "Ctrl+J" }),
    ];

    expect(slotHolders(keybinds, "GLOBAL", "Alt+Shift+ArrowUp").map((kb) => kb.id)).toEqual(["a"]);
    expect(slotHolders(keybinds, "GLOBAL", "Shift+Alt+ArrowUp", "a")).toEqual([]);
  });
});

describe("useEffectiveKeybinds", () => {
  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("keeps the agent's keybind for key presses on the web, not in lists", () => {
    const { result } = renderHook(() => useEffectiveKeybinds());
    expect(result.current.some((kb) => kb.commandId === "workspace.open_agent")).toBe(false);
    const { result: pressed } = renderHook(() => useEffectiveKeybinds(true));
    expect(commandFor(pressed.current, "Ctrl+Shift+A")).toBe("workspace.open_agent");
    expect(commandFor(result.current, "Ctrl+K")).toBe("workspace.open_command_palette");

    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const { result: desktop } = renderHook(() => useEffectiveKeybinds());
    expect(commandFor(desktop.current, "Ctrl+Shift+A")).toBe("workspace.open_agent");
  });

  it("binds Ctrl+Shift+P to switching projects on the web and in the desktop app", () => {
    const { result: web } = renderHook(() => useEffectiveKeybinds(true));
    expect(commandFor(web.current, "Ctrl+Shift+P")).toBe("workspace.switch_project");

    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    const { result: desktop } = renderHook(() => useEffectiveKeybinds(true));
    expect(commandFor(desktop.current, "Ctrl+Shift+P")).toBe("workspace.switch_project");
  });
});

describe("app command keybinds of the connected server", () => {
  const ZEN = keybind({
    id: "home-zen",
    keystroke: "Ctrl+Alt+F6",
    commandId: "workspace.toggle_zen_mode",
    source: "USER",
  });
  const HOME_SETTINGS = keybind({
    id: "home-settings",
    keystroke: "Ctrl+Alt+F7",
    commandId: "workspace.open_settings",
    source: "USER",
  });
  const HOME_DEFAULT = keybind({
    id: "home-default",
    keystroke: "Ctrl+Alt+F8",
    commandId: "workspace.go_back",
    source: "DEFAULT",
  });
  const HOST_SEARCH = keybind({
    id: "host-search",
    keystroke: "Ctrl+Alt+F9",
    commandId: "workspace.open_search",
    source: "USER",
  });

  /** The connected server answers with no workspace, the open workspace's server with one. */
  function serversAnswer(home: ResolvedKeybind[], open: ResolvedKeybind[]) {
    vi.mocked(useResolvedKeybinds).mockImplementation(
      (spaceId?: string, enabled = true) =>
        ({
          data: enabled ? (spaceId === undefined ? home : open) : undefined,
        }) as ReturnType<typeof useResolvedKeybinds>,
    );
  }

  function hostedElsewhere() {
    useRelayStore.setState({
      spaces: { "ws-1": { spaceId: "ws-1", hostServerId: "srv-2" } as SpaceRecord },
    });
  }

  afterEach(() => {
    useRelayStore.setState({ spaces: {} });
    vi.mocked(useResolvedKeybinds).mockImplementation(
      () => ({ data: undefined }) as ReturnType<typeof useResolvedKeybinds>,
    );
  });

  it("rank below this device's bindings and above the workspace's server", () => {
    const device = [keybind({ id: "device:1", keystroke: "Ctrl+Alt+F6", commandId: "app.quit" })];
    const host = [
      keybind({
        id: "host-1",
        keystroke: "Ctrl+Alt+F6",
        commandId: "workspace.open_search",
      }),
      keybind({ id: "host-2", keystroke: "Ctrl+Alt+F10", commandId: "workspace.open_search" }),
    ];
    const home = [ZEN, keybind({ ...ZEN, id: "home-g", keystroke: "Ctrl+Alt+F10" })];
    const keybinds = resolveEffectiveKeybinds(device, host, BUILT_IN_PROFILES.minimal, home);

    expect(commandFor(keybinds, "Ctrl+Alt+F6")).toBe("app.quit");
    expect(commandFor(keybinds, "Ctrl+Alt+F10")).toBe("workspace.toggle_zen_mode");
  });

  it("fire in a workspace another server hosts, without the connected server's other keybinds", () => {
    hostedElsewhere();
    serversAnswer([ZEN, HOME_SETTINGS, HOME_DEFAULT], [HOST_SEARCH]);

    const { result } = renderHook(() => useEffectiveKeybinds());

    expect(commandFor(result.current, "Ctrl+Alt+F6")).toBe("workspace.toggle_zen_mode");
    expect(commandFor(result.current, "Ctrl+Alt+F9")).toBe("workspace.open_search");
    expect(commandFor(result.current, "Ctrl+Alt+F7")).toBeNull();
    expect(commandFor(result.current, "Ctrl+Alt+F8")).toBeNull();
  });

  it("hold the person's macro keybinds where the connected server keeps their macros", () => {
    hostedElsewhere();
    const macro = keybind({
      id: "home-macro",
      keystroke: "Ctrl+Alt+F11",
      commandId: "user.standup",
      source: "USER",
    });
    serversAnswer([ZEN, macro], [HOST_SEARCH]);

    const { result: before } = renderHook(() => useHomeAppKeybinds("ws-1"));
    expect(before.current.map((kb) => kb.id)).toEqual(["home-zen"]);

    queryClient.setQueryData(queryKeys.serverInfo, { capabilities: ["account_macros"] });
    try {
      const { result } = renderHook(() => useHomeAppKeybinds("ws-1"));
      expect(result.current.map((kb) => kb.id)).toEqual(["home-zen", "home-macro"]);
    } finally {
      queryClient.clear();
    }
  });

  it("are not read again in a workspace of the connected server, which already has them", () => {
    serversAnswer([ZEN], [ZEN, HOST_SEARCH]);

    const { result: home } = renderHook(() => useHomeAppKeybinds("ws-1"));
    const { result } = renderHook(() => useEffectiveKeybinds());

    expect(home.current).toEqual([]);
    expect(vi.mocked(useResolvedKeybinds)).toHaveBeenCalledWith(undefined, false);
    expect(result.current.filter((kb) => kb.keystroke === "Ctrl+Alt+F6")).toEqual([ZEN]);
  });

  it("are listed and keep a default's keys from it in a workspace another server hosts", () => {
    const host = [
      HOST_SEARCH,
      keybind({
        id: "host-default",
        keystroke: "Ctrl+Alt+F6",
        commandId: "workspace.open_settings",
      }),
    ];
    const listed = listedKeybinds([], host, profile([]), [ZEN]);

    expect(listed.map((kb) => kb.id)).toEqual(["home-zen", "host-search"]);
    expect(unboundCommands([], host, profile([]), [ZEN])).toEqual([
      { commandId: "workspace.open_settings", context: "GLOBAL" },
    ]);
  });
});
