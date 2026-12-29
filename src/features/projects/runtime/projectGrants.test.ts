import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./agentTeam", () => ({ stopTeam: vi.fn(() => Promise.resolve()) }));

import { lockVault, unlockVault } from "../../../core/accountVault/accountVault";
import { flushSealedStorage } from "../../../core/accountVault/sealedStorage";
import type { AgentSession } from "../../agents/acp/agentSession";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import { useRunningAgentSessionsStore } from "../../agents/state/useAgentSessionsStore";
import { useConnectedAgentsStore } from "../../agents/state/useConnectedAgentsStore";
import { makeProject } from "../__fixtures__/projects";
import { useProjectsStore } from "../state/useProjectsStore";
import { ensureProjectIdentity, makeLeadIdentity } from "./projectIdentity";

const ALICE = { endpoint: "http://localhost:8080/api", principalId: "rimp1_alice" };
const PROGRAM = { id: "p-claude", name: "Claude Code" };

const unlock = () => unlockVault(ALICE, new Uint8Array(32).fill(1));
const connected = () => useConnectedAgentsStore.getState().agents.map((agent) => agent.id);

describe("project identities when the account's data is loaded", () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    lockVault();
  });

  afterEach(() => {
    lockVault();
    useRunningAgentSessionsStore.setState({ sessions: {}, teams: {}, projectIds: {} });
  });

  it("disconnects a lead that ran when the app closed, and keeps the program's own", async () => {
    await unlock();
    useAgentProgramsStore.setState({
      profiles: [
        {
          ...PROGRAM,
          program: "/usr/bin/claude",
          resolvedProgram: "/usr/bin/claude",
          args: [],
          defaultFolder: null,
          presetId: null,
          agentId: "own-claude",
          token: "rimagent_own-token-of-claude",
          addedAt: "2026-12-10T10:00:00.000Z",
        },
      ],
    });
    const team = { id: "t1", name: "Frontend", programs: {}, maxWorkers: 3, reportChannel: null };
    useProjectsStore.setState({
      projects: [
        makeProject(
          "relay",
          "Relay",
          {},
          {
            teams: { on: true, teams: [{ ...team, leadInstructions: "", workerInstructions: "" }] },
          },
        ),
      ],
    });
    const session = { status: "ready", stop: vi.fn(() => Promise.resolve()) };
    useRunningAgentSessionsStore.setState({
      sessions: { lead: session as unknown as AgentSession },
    });
    const member = await ensureProjectIdentity("relay", PROGRAM);
    const lead = await makeLeadIdentity("relay", "t1", "lead", PROGRAM, null);
    expect(connected()).toEqual([member!.agentId, lead!.agentId]);
    await flushSealedStorage();

    lockVault();
    expect(connected()).toEqual([]);
    useRunningAgentSessionsStore.setState({ sessions: {} });
    await unlock();
    expect(connected()).toEqual([member!.agentId]);
    await flushSealedStorage();
    lockVault();
    await unlock();
    expect(connected()).toEqual([member!.agentId]);
  });
});
