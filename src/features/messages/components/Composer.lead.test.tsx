import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.fn();
vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: { request: (...args: unknown[]) => requestMock(...args) },
}));
const runtime = vi.hoisted(() => ({ platform: "desktop" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => runtime.platform,
}));
vi.mock("../../../shared/toast/useToastStore", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
  useToastStore: vi.fn(),
}));
vi.mock("../../plugins/api/usePluginCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/api/usePluginCommands")>()),
  usePluginCommands: () => [],
}));
const sendEncrypted = vi.hoisted(() => vi.fn());
vi.mock("../../e2ee/runtime/send", () => ({
  sendEncrypted,
  EncryptedSendError: class extends Error {},
  EncryptedUploadError: class extends Error {},
}));
vi.mock("../../agents/acp/agentRunner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/agentRunner")>()),
  ...(await import("../../../test/fakeAcpAgent")).fakeAcpAgent.module(),
  allowedAgentPrograms: vi.fn(() => Promise.resolve([])),
  findAgentPrograms: vi.fn((names: string[]) => Promise.resolve(names.map(() => null))),
}));
vi.mock("../../notifications/runtime/desktopNotification", () => ({
  showDesktopNotification: vi.fn(() => Promise.resolve()),
}));
const git = vi.hoisted(() => ({ makeWorkerFolder: vi.fn(), projectRepos: vi.fn() }));
vi.mock("../../agents/acp/workerFolder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../agents/acp/workerFolder")>()),
  ...git,
}));

import { queryClient } from "../../../core/query/queryClient";
import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { toast } from "../../../shared/toast/useToastStore";
import { useShellStore, type DirectDraft } from "../../../shell/state/useShellStore";
import { fakeAcpAgent as agent, helloAnswer } from "../../../test/fakeAcpAgent";
import { serverInfoQueryClient } from "../../../test/serverInfo";
import { LEAD_FOLDER, makeProfile, makeTeam } from "../../agents/leadBox/__fixtures__/leadBox";
import { cancelBoxStart } from "../../agents/leadBox/startFromBox";
import { useLeadBoxStore, useLeadStartStore } from "../../agents/leadBox/useLeadBoxStore";
import { useAgentProgramsStore } from "../../agents/state/useAgentProgramsStore";
import {
  setAgentSessionDepsForTests,
  stopAllAgentSessions,
  useAgentSessionsStore,
} from "../../agents/state/useAgentSessionsStore";
import {
  baseReadHandlers,
  callsTo,
  makeConversation,
  routeRequests,
} from "../../conversations/__fixtures__/conversations";
import type { ConversationSummary } from "../../conversations/types";
import { makeProject } from "../../projects/__fixtures__/projects";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import { useWorkspaceStore } from "../../workspaces/state/useWorkspaceStore";
import { threadDraftKey, useDraftStore } from "../state/useDraftStore";
import { Composer, ThreadComposer } from "./Composer";

const SECRET = "ask why the payroll job lost Dana's salary";
const TASK = { name: /^Task for a new lead in / };
const THREAD_KEY = threadDraftKey("conv-1", "root-1");
const PICK = "Pick one of your teams from the list.";

/** Answers the reads and the sends, with `conversation` as every conversation asked for. */
function serve(conversation: Partial<ConversationSummary> = {}) {
  routeRequests(requestMock, {
    ...baseReadHandlers,
    "query Conversation(": (vars) => ({
      conversation: makeConversation({
        id: (vars.id ?? vars.conversationId ?? "conv-1") as string,
        ...conversation,
      }),
    }),
    "query Commands": () => ({ commands: [] }),
    "mutation SendMessage": () => ({ sendMessage: { id: "m-1" } }),
    "mutation ReplyToMessage": () => ({ replyToMessage: { id: "m-2" } }),
    "mutation CreateConversation": () => ({ createConversation: makeConversation() }),
    "mutation StartTyping": () => ({ startTyping: true }),
  });
}

/** Lets the answered requests and a send that just ended settle. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

interface Where {
  conversationId?: string;
  thread?: boolean;
  encrypted?: boolean;
  draft?: DirectDraft;
}

function tree(qc: QueryClient, { conversationId = "conv-1", thread, encrypted, draft }: Where) {
  const encryption = encrypted ? { sendBlock: null } : undefined;
  return (
    <QueryClientProvider client={qc}>
      {draft ? (
        <Composer workspaceId="ws-1" draft={{ target: draft, encrypted: false }} />
      ) : thread ? (
        <ThreadComposer
          workspaceId="ws-1"
          conversationId={conversationId}
          thread={{ rootMessageId: "root-1", threadId: "t-1" }}
          encryption={encryption}
        />
      ) : (
        <Composer workspaceId="ws-1" conversationId={conversationId} encryption={encryption} />
      )}
      <button type="button">elsewhere</button>
    </QueryClientProvider>
  );
}

/** Draws the composer and waits until it knows its conversation. */
async function show(where: Where = {}) {
  const qc = serverInfoQueryClient();
  const view = render(tree(qc, where));
  await screen.findByRole("textbox");
  await settle();
  return { go: (next: Where) => view.rerender(tree(qc, next)), unmount: view.unmount };
}

const field = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const task = () => screen.getByRole("textbox", TASK) as HTMLTextAreaElement;

/** Types `value` into `box` one character at a time, as a person does. */
function type(value: string, box = field()) {
  for (let end = 1; end <= value.length; end += 1) {
    fireEvent.change(box, { target: { value: value.slice(0, end), selectionStart: end } });
  }
}

const press = (key: string, box = field()) => fireEvent.keyDown(box, { key });

/** Lets the draft's debounced save run. */
const afterDebounce = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
  });

/** Every request, encrypted send and announced typing that could carry what was written. */
function expectNothingSent() {
  for (const needle of ["SendMessage", "ReplyToMessage", "StartTyping", "CreateConversation"]) {
    expect(callsTo(requestMock, `mutation ${needle}`)).toEqual([]);
  }
  expect(sendEncrypted).not.toHaveBeenCalled();
  expect(JSON.stringify(requestMock.mock.calls)).not.toContain("payroll");
}

function expectNoDraft() {
  expect(JSON.stringify(useDraftStore.getState().drafts)).not.toContain("payroll");
}

beforeEach(() => {
  runtime.platform = "desktop";
  requestMock.mockReset();
  queryClient.clear();
  serve();
  agent.reset();
  agent
    .on("initialize", () => helloAnswer())
    .on("session/new", () => ({ sessionId: "sess_1" }))
    .on("session/prompt", () => undefined);
  setAgentSessionDepsForTests({
    bridgeStatus: () =>
      Promise.resolve({ enabled: true, listening: true, error: null, port: 47821 }),
  });
  git.makeWorkerFolder.mockReset().mockResolvedValue(LEAD_FOLDER);
  git.projectRepos.mockReset().mockResolvedValue([{ repo: "", branch: "master", uncommitted: 0 }]);
  useAgentProgramsStore.setState({ profiles: [makeProfile("p1", "Fake Agent")] });
  useProjectsStore.setState({
    projects: [
      makeProject(
        "relay",
        "Relay",
        { "ws-1": { all: true, channelIds: [] } },
        {
          folder: "/home/a/relay",
          agentsRead: true,
          teams: { on: true, teams: [makeTeam("t1", "Backend"), makeTeam("t2", "Front end")] },
        },
      ),
    ],
  });
  useDraftStore.setState({ drafts: {} });
  useWorkspaceStore.setState({ workspaceId: "ws-1" });
  useShellStore.setState({ selectedConversationId: "conv-1", draftDirect: null });
});

afterEach(async () => {
  await act(async () => {
    cancelBoxStart("conv-1");
    cancelBoxStart(THREAD_KEY);
    await stopAllAgentSessions();
    useLeadBoxStore.setState({ boxes: {} });
    useLeadStartStore.setState({ starts: {} });
    useAgentSessionsStore.setState({ recent: [] });
    useProjectsStore.setState({ projects: [] });
    useShellStore.getState().reset();
    useWorkspaceStore.setState({ workspaceId: null });
  });
  setAgentSessionDepsForTests({});
  vi.clearAllMocks();
});

describe("Composer: the list after /lead", () => {
  it("offers /lead, then the teams, and addresses the box to the one picked", async () => {
    await show();
    type("/le");
    fireEvent.click(screen.getByRole("option", { name: /^\/lead/ }));
    expect(field()).toHaveValue("/lead ");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "BackendStart a lead in Relay",
      "Front endStart a lead in Relay",
    ]);
    expect(screen.getByText("Enter picks the team. Nothing is posted.")).toBeInTheDocument();
    press("ArrowDown");
    press("Enter");
    expect(screen.getByRole("textbox", { name: "Task for a new lead in Front end" })).toHaveFocus();
    expect(screen.queryByPlaceholderText("Write a message...")).toBeNull();
  });

  it("takes the task written after a name with a space, with Tab, in a thread too", async () => {
    await show({ thread: true });
    type("/l");
    expect(screen.getByRole("option", { name: /^\/lead/ })).toBeInTheDocument();
    type(`/lead front end ${SECRET}`);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    press("Tab");
    expect(task()).toHaveValue(SECRET);
    expect(useLeadBoxStore.getState().boxes).toEqual({
      [THREAD_KEY]: expect.objectContaining({ teamId: "t2", text: SECRET }),
    });
    expectNothingSent();
    expectNoDraft();
  });

  it("offers no team where no lead can start", async () => {
    runtime.platform = "web";
    await show();
    type("/lea");
    expect(screen.queryByRole("option", { name: /^\/lead/ })).toBeNull();
    type("/lead ");
    expect(screen.queryByRole("option", { name: /^Backend/ })).toBeNull();
  });

  it("sends the line as text once Escape closed the list", async () => {
    await show();
    type("/lead backend hello");
    press("Escape");
    expect(screen.queryByRole("option")).toBeNull();
    press("Enter");
    await waitFor(() =>
      expect(callsTo(requestMock, "mutation SendMessage")).toEqual([
        { input: expect.objectContaining({ text: "/lead backend hello" }) },
      ]),
    );
    expect(useLeadBoxStore.getState().boxes).toEqual({});
  });

  it("does not take that Escape for the next line", async () => {
    await show();
    type("/lead backend hello");
    press("Escape");
    press("Enter");
    await waitFor(() => expect(field()).toHaveValue(""));
    await settle();
    requestMock.mockClear();
    type(`/lead backend ${SECRET}`);
    press("Enter");
    await settle();
    expectNothingSent();
    expect(task()).toHaveValue(SECRET);
  });

  it("does not take that Escape for the line of another conversation", async () => {
    useDraftStore.setState({ drafts: { "conv-2": `/lead backend ${SECRET}` } });
    const { go } = await show();
    type("/lead backend hello");
    press("Escape");
    go({ conversationId: "conv-2" });
    expect(field()).toHaveValue(`/lead backend ${SECRET}`);
    await settle();
    press("Enter");
    expect(task()).toHaveValue(SECRET);
    expectNothingSent();
  });

  it("keeps the text while files are attached", async () => {
    await show();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["x"], "a.txt")] } });
    type(`/lead backend ${SECRET}`);
    press("Enter");
    expect(toast.info).toHaveBeenCalledWith("Leads can't get files yet. Remove the files first.");
    expect(field()).toHaveValue(`/lead backend ${SECRET}`);
    fireEvent.submit(field().closest("form")!);
    expect(field()).toHaveValue(`/lead backend ${SECRET}`);
    expect(useLeadBoxStore.getState().boxes).toEqual({});
    expectNothingSent();
  });
});

describe("Composer: what is written for a lead stays private", () => {
  /** Opens the box from the composer with the secret task, by sending the line. */
  async function address(where: Where = {}) {
    const view = await show(where);
    type(`/lead backend ${SECRET}`);
    fireEvent.submit(field().closest("form")!);
    expect(task()).toHaveValue(SECRET);
    return view;
  }

  it.each([
    ["a channel", {}, "conv-1"],
    ["a thread", { thread: true }, THREAD_KEY],
  ])("goes from %s to the lead alone", async (_where, where, key) => {
    await address(where);
    type(`${SECRET} today`, task());
    await screen.findByText(/^new branch from/);
    press("Enter", task());
    await waitFor(() => expect(useLeadBoxStore.getState().boxes).toEqual({}));
    await waitFor(() => expect(field()).toHaveValue(""));
    await afterDebounce();
    const [prompt] = agent.requests("session/prompt");
    expect(prompt.params).toMatchObject({
      prompt: [{ type: "text", text: `${SECRET} today` }, { type: "resource_link" }, {}],
    });
    expect(useDraftStore.getState().drafts[key]).toBeUndefined();
    expectNothingSent();
    expectNoDraft();
    expect(field()).toHaveFocus();
  });

  it("stays in the box when the start fails", async () => {
    git.makeWorkerFolder.mockRejectedValue(new Error("The project's folder has no commits."));
    await address();
    await screen.findByText(/^new branch from/);
    press("Enter", task());
    expect(await screen.findByRole("alert")).toHaveTextContent(/has no commits/);
    expect(task()).toHaveValue(SECRET);
    await afterDebounce();
    expectNothingSent();
    expectNoDraft();
  });

  it("leaves no draft when the box takes the composer's place", async () => {
    useDraftStore.setState({ drafts: { "conv-1": `/lead backend ${SECRET}` } });
    const { unmount } = await show();
    expect(field()).toHaveValue(`/lead backend ${SECRET}`);
    type(`/lead backend ${SECRET}!`);
    press("Enter");
    expect(useDraftStore.getState().drafts).toEqual({});
    await afterDebounce();
    expect(useDraftStore.getState().drafts).toEqual({});
    type(`${SECRET}?`, task());
    unmount();
    await afterDebounce();
    expect(useDraftStore.getState().drafts).toEqual({});
    expect(useLeadBoxStore.getState().boxes["conv-1"].text).toBe(`${SECRET}?`);
    expectNothingSent();
  });

  it("clears the draft when the composer goes while the box is open", async () => {
    await show();
    type(`/lead ${SECRET}`);
    // The box opens without the composer's own steps, so only its last save is left to go wrong.
    act(() =>
      useLeadBoxStore.getState().open("conv-1", { projectId: "relay", teamId: "t1" }, SECRET),
    );
    expect(task()).toHaveValue(SECRET);
    await afterDebounce();
    expect(useDraftStore.getState().drafts).toEqual({});
  });

  it("waits in its own channel while another is open", async () => {
    const { go } = await address();
    go({ conversationId: "conv-2" });
    expect(field()).toHaveValue("");
    expect(screen.queryByRole("textbox", TASK)).toBeNull();
    type("hello all");
    go({ conversationId: "conv-1" });
    expect(task()).toHaveValue(SECRET);
    expect(useDraftStore.getState().drafts).toEqual({ "conv-2": "hello all" });
    go({ conversationId: "conv-2" });
    expect(field()).toHaveValue("hello all");
    await afterDebounce();
    expectNothingSent();
    expectNoDraft();
  });

  it("becomes the composer's text only when the person leaves the box", async () => {
    await address();
    press("Escape", task());
    expect(field()).toHaveValue(SECRET);
    expect(field()).toHaveAttribute("placeholder", "Write a message...");
    expect(field()).toHaveFocus();
    expect(useLeadBoxStore.getState().boxes).toEqual({});
    expect(useDraftStore.getState().drafts).toEqual({ "conv-1": SECRET });
    expectNothingSent();
  });

  it("does not take the focus from where the person went meanwhile", async () => {
    await address({ thread: true });
    await screen.findByText(/^new branch from/);
    press("Enter", task());
    const elsewhere = screen.getByRole("button", { name: "elsewhere" });
    act(() => elsewhere.focus());
    await waitFor(() => expect(useLeadBoxStore.getState().boxes).toEqual({}));
    expect(field()).toHaveAttribute("placeholder", "Reply in thread...");
    expect(elsewhere).toHaveFocus();
  });

  it("stays stored, out of sight, in a conversation that is encrypted now", async () => {
    act(() =>
      useLeadBoxStore.getState().open("conv-1", { projectId: "relay", teamId: "t1" }, SECRET),
    );
    serve({ encryptedAt: "2026-12-01T00:00:00Z" });
    const { go } = await show({ encrypted: true });
    expect(field()).toHaveValue("");
    type("a message of its own");
    go({ conversationId: "conv-2", encrypted: true });
    expect(useDraftStore.getState().drafts).toEqual({ "conv-1": "a message of its own" });
    expect(useLeadBoxStore.getState().boxes["conv-1"].text).toBe(SECRET);
    expectNothingSent();
  });

  describe("a /lead line that can't start a lead", () => {
    const DIRECT = { conversationType: ConversationTypeEnum.DIRECT, title: null };
    const ENCRYPTED = { encryptedAt: "2026-12-01T00:00:00Z" };
    const line = `/lead nobody ${SECRET}`;

    it.each([
      ["with no such team", {}, {}, "desktop", PICK],
      ["with no such team in a thread", { thread: true }, {}, "desktop", PICK],
      [
        "in a direct message",
        {},
        DIRECT,
        "desktop",
        "Leads can't start from direct messages or groups.",
      ],
      [
        "in a direct message not started yet",
        { draft: { workspaceId: "ws-1", otherUserId: "u-bob" } },
        {},
        "desktop",
        "Leads can't start from direct messages or groups.",
      ],
      ["on the web", {}, {}, "web", "Leads start in the desktop app."],
      ["on the web in a thread", { thread: true }, {}, "web", "Leads start in the desktop app."],
      [
        "in an encrypted channel",
        { encrypted: true },
        ENCRYPTED,
        "desktop",
        "Leads can't start from encrypted conversations.",
      ],
      [
        "in an encrypted direct message",
        { encrypted: true },
        { ...DIRECT, ...ENCRYPTED },
        "desktop",
        "Leads can't start from direct messages or groups.",
      ],
    ] satisfies [string, Where, Partial<ConversationSummary>, string, string][])(
      "%s is not sent and stays to be changed",
      async (_what, where, conversation, platform, sentence) => {
        runtime.platform = platform;
        serve(conversation);
        await show(where);
        type(line);
        press("Enter");
        fireEvent.submit(field().closest("form")!);
        expect(toast.info).toHaveBeenCalledWith(sentence);
        expect(field()).toHaveValue(line);
        await afterDebounce();
        expectNothingSent();
        expect(useLeadBoxStore.getState().boxes).toEqual({});
      },
    );

    it("is not sent when it has a pipe or names several teams", async () => {
      await show();
      type(`/lead | ${SECRET}`);
      press("Enter");
      await settle();
      type("/lead");
      fireEvent.submit(field().closest("form")!);
      expect(toast.info).toHaveBeenCalledWith(PICK);
      expect(toast.info).toHaveBeenCalledTimes(2);
      expect(field()).toHaveValue("/lead");
      expectNothingSent();
    });

    it("is not sent without any team", async () => {
      useProjectsStore.setState({ projects: [] });
      await show();
      type(line);
      press("Enter");
      expect(toast.info).toHaveBeenCalledWith(
        "You have no agent teams yet. Add one in a project's settings.",
      );
      expectNothingSent();
    });
  });
});
