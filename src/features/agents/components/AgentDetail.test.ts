import { describe, expect, it } from "vitest";

import { grantSummary } from "./AgentDetail";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";

function agent(grants: ConnectedAgent["grants"]): ConnectedAgent {
  return {
    id: "a",
    name: "Claude Code",
    tokenHash: "h",
    pairedAt: "2026-11-06T10:00:00.000Z",
    grants,
    pluginApprovals: {},
    commandApprovals: [],
    projectId: null,
  };
}

const NAMES: Record<string, string> = { c1: "a", c2: "b", c3: "c", c4: "d", c5: "e" };
const known = (_workspaceId: string, id: string) => NAMES[id] ?? null;

describe("grantSummary", () => {
  it("counts the channels when no names are offered", () => {
    expect(grantSummary(agent({ w: { all: false, channelIds: ["c1", "c2"] } }))).toBe(
      "2 channels granted",
    );
  });

  it("names up to three channels", () => {
    expect(grantSummary(agent({ w: { all: false, channelIds: ["c1", "c2"] } }), known)).toBe(
      "Reads #a and #b",
    );
    expect(grantSummary(agent({ w: { all: false, channelIds: ["c1"] } }), known)).toBe("Reads #a");
  });

  it("says how many more beyond three", () => {
    expect(
      grantSummary(agent({ w: { all: false, channelIds: ["c1", "c2", "c3", "c4", "c5"] } }), known),
    ).toBe("Reads #a, #b, #c and 2 more");
  });

  it("falls back to the count while a name is unknown, and keeps every channel in a workspace", () => {
    expect(grantSummary(agent({ w: { all: false, channelIds: ["c1", "zz"] } }), known)).toBe(
      "2 channels granted",
    );
    expect(
      grantSummary(
        agent({ x: { all: true, channelIds: [] }, w: { all: false, channelIds: ["c1"] } }),
        known,
      ),
    ).toBe("Every channel in 1 workspace · Reads #a");
  });
});
