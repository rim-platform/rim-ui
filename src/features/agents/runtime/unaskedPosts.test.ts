import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  name: vi.fn<(workspaceId: string, channelId: string) => Promise<string | null>>(),
  open: vi.fn(),
  focus: vi.fn(() => true),
}));
vi.mock("./channelNames", () => ({ shownChannelName: mocks.name }));
vi.mock("../../projects/runtime/givenMessages", () => ({ openGivenMessage: mocks.open }));
vi.mock("../../../shared/utils/windowFocus", () => ({ windowHasFocus: mocks.focus }));

import { useToastStore } from "../../../shared/toast";
import type { AgentSession, AgentSessionStatus } from "../acp/agentSession";
import type { ToolCallStatus } from "../acp/acpClient";
import { useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { postingOf } from "./appPosting";
import { sessionOfPost, tellUnaskedPost } from "./unaskedPosts";

const WS = "01a232f3-e254-7007-9903-8cbfb36d414d";
const DEV = "01a232f4-1631-7263-93a9-501ef0f87aad";
const OPS = "01a232f4-1631-7263-93a9-501ef0f87aae";
const POST = {
  agentId: "agent-1",
  agentName: "Claude\u200b Code",
  workspaceId: WS,
  channelId: DEV,
  messageId: "m1",
};

const AGENT: ConnectedAgent = {
  id: "agent-1",
  name: "Claude Code",
  tokenHash: "hash",
  pairedAt: "2026-12-10T10:00:00.000Z",
  grants: { [WS]: { all: false, channelIds: [DEV, OPS] } },
  pluginApprovals: {},
  commandApprovals: [],
  projectId: null,
  posting: { kind: "chosen", channels: { [WS]: [DEV, OPS] } },
};

/** A stand-in session of `agentId` with one tool call when `call` says so. */
function session(
  agentId: string | null,
  call?: { channelId?: string; status?: ToolCallStatus; input?: unknown },
  status: AgentSessionStatus = "working",
) {
  const { channelId = DEV, status: callStatus = "in_progress", input } = call ?? {};
  const rawInput = input ?? { workspaceId: WS, channelId, text: "Done." };
  const transcript = call
    ? [{ kind: "tool_call", id: "i1", call: { toolCallId: "t1", status: callStatus, rawInput } }]
    : [];
  const notePosted = vi.fn();
  return {
    status,
    notePosted,
    getSnapshot: () => ({ status, rimAgentId: agentId, transcript }),
  } as unknown as AgentSession & { notePosted: typeof notePosted };
}

describe("the session an unasked message came from", () => {
  it("is the agent's only live one", () => {
    const own = session("agent-1");
    const sessions = [session("agent-2"), session(null), session("agent-1", {}, "ended"), own];
    expect(sessionOfPost(sessions, POST)).toBe(own);
  });

  it("is, of several, the one that is sending to the channel", () => {
    const sending = session("agent-1", { status: "pending" });
    const sessions = [
      session("agent-1"),
      session("agent-1", { channelId: OPS }),
      session("agent-1", { status: "completed" }),
      session("agent-1", { input: { workspaceId: WS, channelId: DEV, limit: 20 } }),
      session("agent-1", { input: "text" }),
      sending,
    ];
    expect(sessionOfPost(sessions, POST)).toBe(sending);
  });

  it("is none when it can't be told which, or there is none", () => {
    expect(sessionOfPost([session("agent-1", {}), session("agent-1", {})], POST)).toBeNull();
    expect(sessionOfPost([session("agent-1"), session("agent-1")], POST)).toBeNull();
    expect(sessionOfPost([session("agent-2")], POST)).toBeNull();
  });
});

describe("telling the person of an unasked message", () => {
  const toasts = () => useToastStore.getState().toasts;

  beforeEach(() => {
    mocks.name.mockReset().mockResolvedValue("dev");
    mocks.open.mockReset();
    mocks.focus.mockReturnValue(true);
    useConnectedAgentsStore.setState({ agents: [AGENT] });
  });

  afterEach(() => {
    useToastStore.setState({ toasts: [] });
    useRunningAgentSessionsStore.setState({ sessions: {} });
    useConnectedAgentsStore.setState({ agents: [] });
  });

  it("notes it in the session that sent it, and shows no notice", async () => {
    const own = session("agent-1");
    useRunningAgentSessionsStore.setState({ sessions: { s1: own } });
    tellUnaskedPost(POST);
    expect(own.notePosted).toHaveBeenCalledWith({
      workspaceId: WS,
      channelId: DEV,
      messageId: "m1",
    });
    await Promise.resolve();
    expect(toasts()).toEqual([]);
  });

  it("shows a notice without one, which opens the message or has RIM ask again", async () => {
    tellUnaskedPost(POST);
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
    const [shown] = toasts();
    expect(shown.title).toMatch(/^Claude.+Code posted in #dev without asking$/u);
    expect(shown.title).not.toContain("\u200b");
    expect(shown.persistent).toBe(false);
    expect(shown.action?.label).toBe("Open message");
    shown.action?.onClick();
    expect(mocks.open).toHaveBeenCalledWith({ workspaceId: WS, channelId: DEV, messageId: "m1" });
    expect(shown.secondAction?.label).toBe("Ask me again in #dev");
    shown.secondAction?.onClick();
    expect(postingOf("agent-1")).toEqual({ kind: "chosen", channels: { [WS]: [OPS] } });
    expect(toasts()[0].title).toBe("RIM asks you again");
  });

  it("shows one notice for each message, which waits while the person is away", async () => {
    mocks.focus.mockReturnValue(false);
    tellUnaskedPost(POST);
    tellUnaskedPost({ ...POST, messageId: "m2" });
    await vi.waitFor(() => expect(toasts()).toHaveLength(2));
    expect(toasts().every((shown) => shown.persistent)).toBe(true);
  });

  it("says a channel when its name can't be told, and turns every channel off whole", async () => {
    mocks.name.mockResolvedValue(null);
    useConnectedAgentsStore.setState({ agents: [{ ...AGENT, posting: { kind: "all" } }] });
    tellUnaskedPost(POST);
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].title).toMatch(/posted in a channel without asking$/u);
    expect(toasts()[0].secondAction?.label).toBe("Ask me again");
    toasts()[0].secondAction?.onClick();
    expect(postingOf("agent-1")).toEqual({ kind: "ask" });
  });

  it("offers only the message when the agent is gone", async () => {
    useConnectedAgentsStore.setState({ agents: [] });
    tellUnaskedPost(POST);
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].secondAction).toBeUndefined();
  });
});
