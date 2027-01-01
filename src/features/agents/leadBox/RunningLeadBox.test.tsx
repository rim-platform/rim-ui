import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../../shared/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("../../conversations/api/useConversation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../conversations/api/useConversation")>()),
  useConversation: () => ({ data: { id: "conv-1", title: "incidents" } }),
}));
vi.mock("../../workspaces/api/useMyServers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../workspaces/api/useMyServers")>()),
  useMyServers: () => ({ data: [{ id: "ws-1", name: "Acme" }] }),
}));

import { lockVault, unlockVault } from "../../../core/accountVault/accountVault";
import { toast } from "../../../shared/toast";
import { useShellStore } from "../../../shell/state/useShellStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { renderWithProviders } from "../../../test/utils";
import { useDraftStore } from "../../messages/state/useDraftStore";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import {
  agentSessionOf,
  setAgentSessionDepsForTests,
  setLeadInstructions,
  startAgentSession,
  stopAgentSession,
  stopAllAgentSessions,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../state/useAgentSessionsStore";
import { makeProfile, makeTeam } from "./__fixtures__/leadBox";
import { RunningLeadBox } from "./RunningLeadBox";
import { useLeadBoxStore, useLeadStartStore } from "./useLeadBoxStore";

const ALICE = { endpoint: "http://localhost:8080/api", principalId: "rimp1_alice" };
const STEERING = { _meta: { steering: { supported: true } } };
/** The ids of the prompts and of the messages into a turn that wait for the agent's answer. */
let prompts: number[] = [];
let steers: number[] = [];

function setProject({ reads = true, instructions = "" } = {}) {
  useProjectsStore.setState({
    projects: [
      makeProject(
        "relay",
        "Relay",
        { "ws-1": { all: false, channelIds: ["conv-1"] } },
        {
          agentsRead: reads,
          teams: {
            on: true,
            teams: [makeTeam("t1", "Backend", { leadInstructions: instructions })],
          },
        },
      ),
    ],
  });
}

/** A lead named "Sync rewrite" that is ready, of an agent that takes messages mid-turn or not. */
async function startLead({ steering = false } = {}): Promise<string> {
  agent.on("initialize", () => ({ ...helloAnswer(), ...(steering ? STEERING : {}) }));
  const key = startAgentSession(
    makeProfile("p1", "Fake"),
    "/home/a/relay",
    "relay",
    "Sync rewrite",
    {
      team: { role: "lead", teamId: "t1", folder: null },
    },
  );
  await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
  return key;
}

/** Gives the lead a first prompt, whose turn goes on. */
async function work(key: string) {
  act(() => void agentSessionOf(key)!.prompt("First"));
  await vi.waitFor(() => expect(prompts).toHaveLength(1));
}

const box = () => useLeadBoxStore.getState().boxes["conv-1"];
const field = () => screen.getByRole("textbox", { name: "Message for Sync rewrite" });
const sendButton = () => screen.getByRole("button", { name: "Send" });
/** The words of each request of `method`, without what goes with them. */
const words = (method = "session/prompt") =>
  agent
    .requests(method)
    .map((message) => (message.params as { prompt: { text: string }[] }).prompt[0].text);

function show(
  sessionKey: string,
  text = "use the old schema",
  rootMessageId: string | null = null,
) {
  useLeadBoxStore.getState().open("conv-1", { projectId: "relay", teamId: "t1", sessionKey }, text);
  renderWithProviders(
    <RunningLeadBox
      workspaceId="ws-1"
      conversationId="conv-1"
      textKey="conv-1"
      rootMessageId={rootMessageId}
    />,
  );
  return userEvent.setup();
}

beforeEach(() => {
  prompts = [];
  steers = [];
  agent.reset();
  agent
    .on("session/new", () => ({ sessionId: "sess_1" }))
    .on("session/prompt", (_params, id) => void prompts.push(id))
    .on("_session/steering", (_params, id) => void steers.push(id));
  setAgentSessionDepsForTests({
    bridgeStatus: () =>
      Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
  });
  setProject();
});

afterEach(async () => {
  await act(async () => {
    await stopAllAgentSessions();
    useLeadBoxStore.setState({ boxes: {} });
    useLeadStartStore.setState({ starts: {} });
    useAgentSessionsStore.setState({ recent: [] });
    useDraftStore.setState({ drafts: {} });
    useProjectsStore.setState({ projects: [] });
    useShellStore.getState().reset();
  });
  setAgentSessionDepsForTests({});
  vi.clearAllMocks();
});

describe("the box of a running lead", () => {
  it("says who gets the text and that nothing is posted, and takes the focus", async () => {
    show(await startLead());
    expect(screen.getByRole("form", { name: "To Sync rewrite" })).toHaveTextContent(
      "Backend · Relay",
    );
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute("placeholder", "What should it know?");
    expect(field()).toHaveAccessibleDescription(
      "Goes only to the lead. Nothing is posted in #incidents.",
    );
    expect(screen.getByText("Writing to Sync rewrite. Nothing is posted.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByText("Gets a link to #incidents.")).toBeInTheDocument();
  });

  it("prompts a ready lead with the link to the thread, closes and says so", async () => {
    const key = await startLead();
    const user = show(key, "use the old schema", "root-1");
    await user.keyboard("{Enter}{Enter}");
    await waitFor(() => expect(box()).toBeUndefined());
    expect(agent.requests("session/prompt").map((message) => message.params)).toEqual([
      expect.objectContaining({
        prompt: [
          { type: "text", text: "use the old schema" },
          expect.objectContaining({
            uri: "rim://workspace/ws-1/conversation/conv-1/message/root-1",
          }),
          expect.objectContaining({ type: "text" }),
        ],
      }),
    ]);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Sent to Sync rewrite.", {
      action: { label: "Open", onClick: expect.any(Function) },
    });
    vi.mocked(toast.success).mock.calls[0][1]?.action?.onClick();
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key });
    expect(useDraftStore.getState().drafts).toEqual({});
  });

  it("sends no link when the project's agents may not read the channel", async () => {
    setProject({ reads: false });
    const user = show(await startLead());
    expect(screen.getByText(/^Relay's agents can't read #incidents\./)).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(agent.requests("session/prompt")[0].params).toMatchObject({
      prompt: [{ type: "text", text: "use the old schema" }],
    });
  });

  it("goes into the running turn of a lead that takes it", async () => {
    const key = await startLead({ steering: true });
    await work(key);
    const user = show(key);
    expect(screen.getByText("It is working. It gets your message now.")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(steers).toHaveLength(1));
    expect(box()?.text).toBe("use the old schema");
    await user.keyboard("{Enter}");
    await act(async () => agent.respond(steers[0], { outcome: "injected" }));
    await waitFor(() => expect(box()).toBeUndefined());
    expect(words("_session/steering")).toEqual(["use the old schema"]);
    expect(words()).toEqual(["First"]);
    expect(toast.success).toHaveBeenCalledWith("Sent to Sync rewrite.", expect.anything());
  });

  it("is queued for a lead that can't take it mid-turn", async () => {
    const key = await startLead();
    await work(key);
    const user = show(key);
    expect(
      screen.getByText("It is working. It gets your message when it finishes."),
    ).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(box()).toBeUndefined());
    expect(
      agentSessionOf(key)
        ?.getSnapshot()
        .queued.map(({ text }) => text),
    ).toEqual(["use the old schema"]);
    expect(words()).toEqual(["First"]);
    expect(toast.success).toHaveBeenCalledWith("Queued for Sync rewrite.", expect.anything());
  });

  it("says that the lead waits for an answer, without what it asks", async () => {
    const key = await startLead();
    await work(key);
    const user = show(key);
    act(() =>
      agent.ask(9, "session/request_permission", {
        sessionId: "sess_1",
        toolCall: { toolCallId: "t", title: "rm -rf secrets" },
        options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }],
      }),
    );
    expect(await screen.findByText("It waits for your answer.")).toBeInTheDocument();
    expect(screen.queryByText(/rm -rf/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open its session" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "agent-session", key });
  });

  it("keeps text written while the message was on its way", async () => {
    const key = await startLead({ steering: true });
    await work(key);
    const user = show(key);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(steers).toHaveLength(1));
    await user.keyboard(" and test it");
    await act(async () => agent.respond(steers[0], { outcome: "injected" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(box()?.text).toBe("use the old schema and test it");
    expect(sendButton()).toBeEnabled();
  });

  it("says nothing to the account that signs in while the message is on its way", async () => {
    globalThis.indexedDB = new IDBFactory();
    await unlockVault(ALICE, new Uint8Array(32).fill(1));
    setProject();
    const key = await startLead({ steering: true });
    await work(key);
    const user = show(key);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(steers).toHaveLength(1));
    await act(async () => {
      lockVault();
      agent.respond(steers[0], { outcome: "injected" });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows why a message was refused and keeps it", async () => {
    const key = await startLead();
    const user = show(key);
    vi.spyOn(agentSessionOf(key)!, "prompt").mockRejectedValue(new Error("Not now."));
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not now.");
    expect(field()).toHaveValue("use the old schema");
    expect(toast.success).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(useLeadStartStore.getState().starts).toEqual({});
    expect(useDraftStore.getState().drafts).toEqual({ "conv-1": "use the old schema" });
  });

  it("adds the team's instructions only while the lead has still to get them", async () => {
    setProject({ instructions: "Small steps." });
    const key = await startLead();
    act(() => setLeadInstructions(key, null));
    const user = show(key);
    expect(screen.getByText("Backend's instructions go with your next message.")).toBeVisible();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(words()[0]).toBe("use the old schema\n\nFrom RIM, for the Backend team:\nSmall steps.");
    expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({});
  });

  it("sends a command of the agent alone and keeps the instructions for later", async () => {
    setProject({ instructions: "Small steps." });
    const key = await startLead();
    act(() => setLeadInstructions(key, null));
    const user = show(key, "/compact");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(words()).toEqual(["/compact"]);
    expect(useRunningAgentSessionsStore.getState().leadInstructions).toEqual({ [key]: null });
  });

  it("keeps the text of a lead that ended, for a new lead of the team", async () => {
    const key = await startLead();
    const user = show(key);
    await act(() => stopAgentSession(key));
    expect(await screen.findByRole("alert")).toHaveTextContent("This lead has ended.");
    expect(sendButton()).toBeDisabled();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(prompts).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Start a new lead in Backend" }));
    expect(box()).toMatchObject({ sessionKey: null, teamId: "t1", text: "use the old schema" });
  });

  it("says so after a restart, when the session is only among the recent ones", () => {
    show("gone");
    expect(screen.getByRole("form", { name: "To Backend lead" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This lead has ended.");
    expect(screen.getByRole("button", { name: "Back to writing in #incidents" })).toBeVisible();
  });
});

describe("a stored box", () => {
  it("without a session is a new lead's, and one with a bad session is dropped", () => {
    const stored = {
      projectId: "relay",
      teamId: "t1",
      profileId: null,
      text: "x",
      instructions: null,
    };
    const { merge } = useLeadBoxStore.persist.getOptions();
    const boxes = {
      old: stored,
      kept: { ...stored, sessionKey: "k" },
      bad: { ...stored, sessionKey: 4 },
    };
    expect(merge?.({ boxes }, useLeadBoxStore.getState()).boxes).toEqual({
      old: { ...stored, sessionKey: null },
      kept: { ...stored, sessionKey: "k" },
    });
  });
});
