import { describe, expect, it, vi } from "vitest";

import type { GrantChannel } from "../../runtime/grants";
import { rimPlaceIds, rimPlaces, rimPlacesLine, type RimPlaceLookup } from "./rimPlaces";

const WS = "01a232f3-e254-7007-9903-8cbfb36d414d";
const CH = "01a232f4-1631-7263-93a9-501ef0f87aad";
const DM = "01a232f4-0000-7263-93a9-501ef0f87aad";
const SECRET = "01a232f4-1111-7263-93a9-501ef0f87aad";
const DIRECT_SPACE = "01a232f3-ffff-7007-9903-8cbfb36d414d";

const CONVERSATIONS: Record<string, GrantChannel & { title: string }> = {
  [CH]: { id: CH, isChannel: true, encrypted: false, title: "backend" },
  [DM]: { id: DM, isChannel: false, encrypted: false, title: "Alice" },
  [SECRET]: { id: SECRET, isChannel: true, encrypted: true, title: "secret" },
};

/** Lookups over one workspace with a channel, a direct message and an encrypted channel. */
function fakeLookup(overrides: Partial<RimPlaceLookup> = {}): RimPlaceLookup {
  return {
    workspaces: vi.fn(() => Promise.resolve([{ id: WS, name: "Demo Team" }])),
    isDirectSpace: vi.fn((id: string) => id === DIRECT_SPACE),
    lookup: vi.fn((workspaceId: string, channelId: string) => {
      const known = workspaceId === WS ? CONVERSATIONS[channelId] : undefined;
      return Promise.resolve(
        known ? { id: known.id, isChannel: known.isChannel, encrypted: known.encrypted } : null,
      );
    }),
    channelName: vi.fn((workspaceId: string, channelId: string) =>
      Promise.resolve(
        (workspaceId === WS ? CONVERSATIONS[channelId]?.title : undefined) ?? channelId,
      ),
    ),
    ...overrides,
  };
}

describe("rimPlaceIds", () => {
  it("takes workspaceId and channelId from a top-level object", () => {
    expect(rimPlaceIds({ workspaceId: WS, channelId: CH, text: "hi" })).toEqual({
      workspaceId: WS,
      channelId: CH,
    });
  });

  it("finds nothing in input that is not an object, or in nested objects", () => {
    const none = { workspaceId: null, channelId: null };
    expect(rimPlaceIds(undefined)).toEqual(none);
    expect(rimPlaceIds(null)).toEqual(none);
    expect(rimPlaceIds(42)).toEqual(none);
    expect(rimPlaceIds(WS)).toEqual(none);
    expect(rimPlaceIds([WS, CH])).toEqual(none);
    expect(rimPlaceIds({ arguments: { workspaceId: WS, channelId: CH } })).toEqual(none);
  });

  it("ignores values that are not shaped like ids", () => {
    expect(rimPlaceIds({ workspaceId: 7, channelId: "x".repeat(1_000_000) } as never)).toEqual({
      workspaceId: null,
      channelId: null,
    });
    expect(rimPlaceIds({ workspaceId: "Demo Team", channelId: { id: CH } })).toEqual({
      workspaceId: null,
      channelId: null,
    });
  });
});

describe("rimPlaces", () => {
  it("names the workspace and the channel", async () => {
    expect(await rimPlaces({ workspaceId: WS, channelId: CH }, fakeLookup())).toEqual([
      { kind: "workspace", name: "Demo Team" },
      { kind: "channel", name: "backend", workspaceName: "Demo Team" },
    ]);
  });

  it("names the workspace alone when no channel is given or it is unknown", async () => {
    expect(await rimPlaces({ workspaceId: WS, query: "deploy" }, fakeLookup())).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
    expect(await rimPlaces({ workspaceId: WS, channelId: "01unknown" }, fakeLookup())).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
  });

  it("names the channel alone when the workspace is not listed", async () => {
    const deps = fakeLookup({ workspaces: () => Promise.reject(new Error("offline")) });
    expect(await rimPlaces({ workspaceId: WS, channelId: CH }, deps)).toEqual([
      { kind: "channel", name: "backend" },
    ]);
  });

  it("names nothing for unknown ids or input without ids", async () => {
    const deps = fakeLookup();
    expect(await rimPlaces({ workspaceId: "01other", channelId: CH }, deps)).toEqual([]);
    expect(await rimPlaces({ command: "npm test" }, deps)).toEqual([]);
    expect(await rimPlaces(undefined, deps)).toEqual([]);
    expect(await rimPlaces([{ workspaceId: WS }], deps)).toEqual([]);
    expect(deps.workspaces).toHaveBeenCalledTimes(1);
    expect(deps.lookup).toHaveBeenCalledTimes(1);
  });

  it("leaves out direct messages, groups and encrypted conversations", async () => {
    const deps = fakeLookup();
    expect(await rimPlaces({ workspaceId: WS, channelId: DM }, deps)).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
    expect(await rimPlaces({ workspaceId: WS, channelId: SECRET }, deps)).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
    expect(deps.channelName).not.toHaveBeenCalled();
  });

  it("names nothing in a direct space and looks nothing up there", async () => {
    const deps = fakeLookup();
    expect(await rimPlaces({ workspaceId: DIRECT_SPACE, channelId: CH }, deps)).toEqual([]);
    expect(deps.workspaces).not.toHaveBeenCalled();
    expect(deps.lookup).not.toHaveBeenCalled();
  });

  it("names nothing for a channel the person cannot see", async () => {
    const deps = fakeLookup({ lookup: () => Promise.resolve(null) });
    expect(await rimPlaces({ workspaceId: WS, channelId: CH }, deps)).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
  });

  it("does not name a channel by its id when it has no title", async () => {
    const deps = fakeLookup({ channelName: (_ws, channelId) => Promise.resolve(channelId) });
    expect(await rimPlaces({ workspaceId: WS, channelId: CH }, deps)).toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
  });

  it("never throws, whatever the lookups do", async () => {
    const deps = fakeLookup({
      isDirectSpace: () => {
        throw new Error("boom");
      },
    });
    await expect(rimPlaces({ workspaceId: WS, channelId: CH }, deps)).resolves.toEqual([]);
    const failing = fakeLookup({
      lookup: () => Promise.reject(new Error("down")),
      channelName: () => Promise.reject(new Error("down")),
    });
    await expect(rimPlaces({ workspaceId: WS, channelId: CH }, failing)).resolves.toEqual([
      { kind: "workspace", name: "Demo Team" },
    ]);
  });
});

describe("rimPlacesLine", () => {
  it("says the channel and its workspace, either alone, or nothing", () => {
    expect(
      rimPlacesLine([
        { kind: "workspace", name: "Demo Team" },
        { kind: "channel", name: "backend", workspaceName: "Demo Team" },
      ]),
    ).toBe("In RIM: #backend in Demo Team");
    expect(rimPlacesLine([{ kind: "workspace", name: "Demo Team" }])).toBe("In RIM: Demo Team");
    expect(rimPlacesLine([{ kind: "channel", name: "backend" }])).toBe("In RIM: #backend");
    expect(rimPlacesLine([])).toBeNull();
  });
});
