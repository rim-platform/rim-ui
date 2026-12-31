import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandInitiator } from "../../../core/graphql/generated/schema-types";
import type { ConnectedAgent } from "../state/useConnectedAgentsStore";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  fetchConversation: vi.fn(),
  fetchMyServers: vi.fn(),
  pinnedEncrypted: vi.fn(),
  showWindow: vi.fn(),
  direct: new Set<string>(),
}));

vi.mock("../../../core/graphql/client", () => ({ graphqlClient: { request: mocks.request } }));
vi.mock("../../agent/tools/loader", () => ({ EXECUTE_COMMAND_MUTATION: "the mutation" }));
vi.mock("../../conversations/api/useConversation", () => ({
  fetchConversation: mocks.fetchConversation,
  findCachedConversation: vi.fn(),
}));
vi.mock("../../conversations/api/useChannels", () => ({
  BROWSE_FILTER: {},
  fetchChannels: vi.fn(),
}));
vi.mock("../../e2ee/runtime/pins", () => ({ pinnedEncrypted: mocks.pinnedEncrypted }));
vi.mock("../../workspaces/api/useMyServers", () => ({ fetchMyServers: mocks.fetchMyServers }));
vi.mock("../../relay/state/useRelayStore", () => ({
  isDirectSpace: (id: string) => mocks.direct.has(id),
}));
vi.mock("../../plugins/chat/appMessageService", () => ({ appChatDeps: {} }));
vi.mock("../../updater/api/serverInfoApi", () => ({
  fetchServerInfo: () => Promise.resolve({ features: [], capabilities: ["command_run_id"] }),
}));
vi.mock("../../desktop-shell/api/desktopShell", () => ({ desktopShowWindow: mocks.showWindow }));

import { logger } from "../../../core/logger";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { useToastStore } from "../../../shared/toast";
import { trackOpenDialog } from "../../../shared/ui/hostDialogs";
import { useConfirmationModalStore } from "../../agent/state/confirmationModalStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { useAgentRecordStore } from "../state/useAgentRecordStore";
import { useConnectedAgentsStore } from "../state/useConnectedAgentsStore";
import { appAgentChanges } from "./appAgentChanges";
import { answerMcpMessage } from "./mcpServer";

const AGENT: ConnectedAgent = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-11-06T10:00:00.000Z",
  grants: { w1: { all: true, channelIds: [] } },
};
const ARGS = { workspaceId: "w1", channelId: "c1", text: "hello" };
const STORE = useConfirmationModalStore;

/** A connected agent of its own: the changes keep each agent's cooldown across tests. */
function freshAgent(id: string): ConnectedAgent {
  const agent = { ...AGENT, id };
  useConnectedAgentsStore.setState({ agents: [agent] });
  return agent;
}

function challenge(expiresAt = new Date(Date.now() + 60_000).toISOString()) {
  return {
    executeCommand: {
      status: "CONFIRMATION_REQUIRED",
      message: "",
      confirmationRequired: { token: "tok", argsHash: "hash", expiresAt },
    },
  };
}

const POSTED = {
  executeCommand: { status: "SUCCESS", message: "", payload: { message_id: "m1" } },
};

function inputs() {
  return mocks.request.mock.calls.map(
    ([, variables]) => (variables as { input: Record<string, unknown> }).input,
  );
}

/** Waits until the dialog's request is open. */
async function requestOpen() {
  await vi.waitFor(() => expect(STORE.getState().request).not.toBeNull());
  return STORE.getState().request!;
}

describe("appAgentChanges", () => {
  beforeEach(() => {
    mocks.request.mockReset();
    mocks.showWindow.mockReset().mockResolvedValue(null);
    mocks.fetchConversation.mockReset().mockResolvedValue({
      id: "c1",
      title: "general",
      conversationType: "CHANNEL",
      encryptedAt: null,
    });
    mocks.fetchMyServers.mockReset().mockResolvedValue([{ id: "w1", name: "Acme" }]);
    mocks.pinnedEncrypted.mockReset().mockResolvedValue(false);
    mocks.direct.clear();
    STORE.getState().reset();
    useConnectedAgentsStore.setState({ agents: [AGENT] });
    useAgentRecordStore.setState({ entries: [] });
  });

  afterEach(() => {
    STORE.getState().reset();
    useConnectedAgentsStore.setState({ agents: [] });
    useAgentRecordStore.setState({ entries: [] });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("asks the server as an agent, naming only the ids it was given", async () => {
    mocks.request.mockResolvedValueOnce(POSTED);
    const answer = appAgentChanges.sendMessage(AGENT, ARGS);
    await requestOpen();
    STORE.getState().approve();
    await answer;
    expect(inputs()).toEqual([
      {
        commandId: "chat.post_message",
        args: { server_id: "w1", conversation_id: "c1", text: "hello" },
        commandContext: { workspaceId: "w1", conversationId: "c1" },
        initiator: CommandInitiator.AGENT,
        runId: expect.stringMatching(/^r_[A-Za-z0-9_-]{16}$/),
      },
    ]);
    expect(mocks.request.mock.calls[0][0]).toBe("the mutation");
  });

  it("shows the dialog, and sends with the proof when the person confirms", async () => {
    mocks.request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(POSTED);
    const answer = appAgentChanges.sendMessage(AGENT, ARGS);
    const request = await requestOpen();
    expect(request).toMatchObject({
      initiator: "agent",
      commandId: "chat.post_message",
      toolName: "send a message",
      args: {},
      verb: null,
      token: expect.any(String),
      argsHash: "",
      outsideAgent: {
        name: "Claude Code",
        target: [
          { label: "Workspace", value: "Acme" },
          { label: "Channel", value: "general" },
        ],
        text: "hello",
      },
    });
    expect(mocks.showWindow).toHaveBeenCalledOnce();
    expect(mocks.request).not.toHaveBeenCalled();

    STORE.getState().approve();
    expect(await answer).toMatchObject({ isError: false, payload: { messageId: "m1" } });
    expect(inputs()[1]).toEqual({
      commandId: "chat.post_message",
      args: { server_id: "w1", conversation_id: "c1", text: "hello" },
      commandContext: { workspaceId: "w1", conversationId: "c1" },
      initiator: CommandInitiator.AGENT,
      runId: inputs()[0].runId,
      confirmation: { inBandToken: { token: "tok", argsHash: "hash" } },
    });
    expect(inputs()[0].runId).toMatch(/^r_[A-Za-z0-9_-]{16}$/);
    expect(
      useAgentRecordStore.getState().entries.every((entry) => entry.runId === inputs()[0].runId),
    ).toBe(true);
    expect(useAgentRecordStore.getState().entries.map((entry) => entry.change)).toEqual([
      "asked",
      "sent",
    ]);
  });

  it("leaves the run id out for a server that doesn't keep runs", async () => {
    const kept = queryClient.getQueryData(queryKeys.serverInfo);
    queryClient.setQueryData(queryKeys.serverInfo, { features: [], capabilities: [] });
    mocks.request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(POSTED);
    const answer = appAgentChanges.sendMessage(freshAgent("no-runs"), ARGS);
    await requestOpen();
    STORE.getState().approve();
    expect(await answer).toMatchObject({ isError: false });
    expect(inputs().every((input) => !("runId" in input))).toBe(true);
    queryClient.setQueryData(queryKeys.serverInfo, kept);
  });

  it("uses the channel's id in the dialog when it has no title", async () => {
    mocks.fetchConversation.mockResolvedValue({
      id: "c1",
      conversationType: "CHANNEL",
      encryptedAt: null,
    });
    mocks.request.mockResolvedValueOnce(challenge());
    const answer = appAgentChanges.sendMessage(freshAgent("no-title"), ARGS);
    expect((await requestOpen()).outsideAgent?.target[1].value).toBe("c1");
    STORE.getState().reject();
    await answer;
  });

  it("answers busy without touching what is open, and without bringing the window forward", async () => {
    const own = STORE.getState().open({
      commandId: "x",
      toolName: "x",
      args: {},
      token: "own",
      argsHash: "h",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    mocks.request.mockResolvedValueOnce(challenge());
    const outcome = await appAgentChanges.sendMessage(AGENT, ARGS);
    expect(outcome.payload).toMatchObject({ refusal: "FAILED", retrySafe: true });
    expect(STORE.getState().request?.token).toBe("own");
    expect(mocks.showWindow).not.toHaveBeenCalled();
    STORE.getState().approve();
    await expect(own).resolves.toEqual({ approved: true });
  });

  it("answers busy while any other dialog is open", async () => {
    const stop = trackOpenDialog();
    const outcome = await appAgentChanges.sendMessage(freshAgent("other-dialog"), ARGS);
    stop();
    expect(outcome.payload).toMatchObject({ refusal: "FAILED", retrySafe: true });
    expect(STORE.getState().request).toBeNull();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  describe("without asking the person", () => {
    const allowed = (id: string, posting: ConnectedAgent["posting"]) => {
      const agent: ConnectedAgent = { ...AGENT, id, projectId: null, posting };
      useConnectedAgentsStore.setState({ agents: [agent] });
      return agent;
    };

    afterEach(() => useToastStore.setState({ toasts: [] }));

    it("posts with the proof, brings no window forward, and says so in a notice", async () => {
      mocks.request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(POSTED);
      const agent = allowed("posts", { kind: "chosen", channels: { w1: ["c1"] } });
      const stop = trackOpenDialog();
      expect(await appAgentChanges.sendMessage(agent, ARGS)).toMatchObject({
        payload: { outcome: "sent", messageId: "m1" },
      });
      stop();
      expect(STORE.getState().request).toBeNull();
      expect(mocks.showWindow).not.toHaveBeenCalled();
      expect(inputs()[1]).toMatchObject({
        confirmation: { inBandToken: { token: "tok", argsHash: "hash" } },
      });
      expect(useAgentRecordStore.getState().entries).toEqual([
        expect.objectContaining({ change: "asked", unasked: true }),
        expect.objectContaining({ change: "sent", unasked: true }),
      ]);
      await vi.waitFor(() =>
        expect(useToastStore.getState().toasts[0]?.title).toBe(
          "Claude Code posted in #general without asking",
        ),
      );
    });

    it("posts a lead's report where its project lets it, and asks for a worker's message", async () => {
      const places = { w1: { all: false, channelIds: ["c1"] } };
      const team = { id: "t1", name: "Frontend", programs: {}, maxWorkers: 3 };
      useProjectsStore.setState({
        projects: [
          makeProject("relay", "Relay", places, {
            agentsRead: true,
            posting: { kind: "all" },
            teams: {
              on: true,
              teams: [
                {
                  ...team,
                  reportChannel: { workspaceId: "w1", channelId: "c1" },
                  leadInstructions: "",
                  workerInstructions: "",
                },
              ],
            },
          }),
        ],
      });
      const ofProject = { ...AGENT, grants: places, projectId: "relay" };
      const lead = { ...ofProject, id: "lead", leadOf: "t1", leadKey: "k1" };
      const worker = { ...ofProject, id: "worker", workerKey: "k2" };
      useConnectedAgentsStore.setState({ agents: [lead, worker] });
      mocks.request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(POSTED);
      const report = await answerMcpMessage(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "rim_post_report", arguments: { text: "Done." } },
        }),
        lead,
        { changes: appAgentChanges } as Parameters<typeof answerMcpMessage>[2],
      );
      expect(report.body).toContain("sent");
      expect(STORE.getState().request).toBeNull();
      expect(useAgentRecordStore.getState().entries.at(-1)).toMatchObject({
        change: "sent",
        unasked: true,
      });

      const asked = appAgentChanges.sendMessage(worker, ARGS);
      await requestOpen();
      STORE.getState().reject();
      expect(await asked).toMatchObject({ payload: { outcome: "discarded" } });
      useProjectsStore.setState({ projects: [] });
    });

    it("follows the setting as it is now, not as it was when the call came in", async () => {
      const agent = allowed("was-allowed", { kind: "all" });
      useConnectedAgentsStore.getState().setPosting(agent.id, { kind: "ask" });
      const answer = appAgentChanges.sendMessage(agent, ARGS);
      await requestOpen();
      STORE.getState().reject();
      expect(await answer).toMatchObject({ payload: { outcome: "discarded" } });
      expect(mocks.request).not.toHaveBeenCalled();
    });
  });

  it("goes on when the window cannot be brought forward", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    mocks.showWindow.mockRejectedValue(new Error("no window"));
    mocks.request.mockResolvedValueOnce(challenge());
    const answer = appAgentChanges.sendMessage(freshAgent("no-window"), ARGS);
    await requestOpen();
    STORE.getState().reject();
    expect(await answer).toMatchObject({ payload: { outcome: "discarded" } });
  });

  it("ends the request at its expiry with no dialog on screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    mocks.request.mockResolvedValueOnce(challenge());
    const answer = appAgentChanges.sendMessage(freshAgent("no-dialog"), ARGS);
    await vi.waitFor(() => expect(STORE.getState().request).not.toBeNull());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(STORE.getState().request).toBeNull();
    expect(await answer).toMatchObject({ payload: { outcome: "expired" } });
  });
});
