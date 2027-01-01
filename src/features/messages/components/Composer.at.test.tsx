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
  startAgentSession,
  agentSessionOf,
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
const MESSAGE = { name: /^Message for / };
const THREAD_KEY = threadDraftKey("conv-1", "root-1");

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

/** The text of each message sent to the conversation. */
const sentTexts = () =>
  callsTo(requestMock, "mutation SendMessage").map((vars) => (vars.input as { text: string }).text);

/** Starts a lead of Backend named `title` and waits until it can be written to. */
async function startLead(title: string): Promise<string> {
  let key = "";
  await act(async () => {
    key = startAgentSession(makeProfile("p1", "Fake Agent"), "/home/a/relay", "relay", title, {
      team: { role: "lead", teamId: "t1", folder: null },
    });
    await vi.waitFor(() => expect(agentSessionOf(key)?.status).toBe("ready"));
  });
  return key;
}

const options = () => screen.queryAllByRole("option").map((option) => option.textContent);
const dialog = () => screen.getByRole("dialog");
const answer = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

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

describe("Composer: the list after @", () => {
  beforeEach(() => {
    useProjectsStore.setState((state) => ({
      projects: [
        ...state.projects,
        makeProject(
          "site",
          "Site",
          {},
          {
            teams: { on: true, teams: [makeTeam("t3", "Alchemy"), makeTeam("t4", "Alerts")] },
          },
        ),
      ],
    }));
  });

  it("lists people first, then leads and teams, three at most, in one selection", async () => {
    await startLead("Alpha sync");
    useProjectsStore.setState((state) => ({
      projects: [
        ...state.projects,
        makeProject("w", "Wiki", {}, { teams: { on: true, teams: [makeTeam("t5", "Alto")] } }),
      ],
    }));
    await show();
    type("@al");
    expect(options()).toEqual([
      "AAlice@alice",
      "Alpha syncWrite to this lead",
      "AlchemyStart a lead in Site",
      "AlertsStart a lead in Site",
    ]);
    expect(screen.getByRole("option", { selected: true })).toHaveTextContent("Alice");
    expect(screen.queryByText("Nothing is posted.")).toBeNull();
    press("ArrowUp");
    press("ArrowDown");
    const lead = screen.getByRole("option", {
      name: "Alpha sync, running lead in Relay, writes to it",
      selected: true,
    });
    expect(field()).toHaveAttribute("aria-activedescendant", lead.id);
    expect(field()).toHaveAttribute("aria-controls", screen.getByRole("listbox").id);
    expect(screen.getByText("Nothing is posted.")).toBeInTheDocument();
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    expect(
      screen.getByRole("option", {
        name: "Alerts, agent team in Site, starts a lead on this computer",
        selected: true,
      }),
    ).toBeInTheDocument();
  });

  it("opens the lead box for a team picked with Enter, Tab or a click", async () => {
    await show();
    type("@fro");
    press("Enter");
    expect(screen.getByRole("textbox", { name: "Task for a new lead in Front end" })).toHaveFocus();
    press("Escape", task());
    type("@front end");
    press("Tab");
    expect(task()).toHaveValue("");
    press("Escape", task());
    fireEvent.change(field(), { target: { value: `@b ${SECRET}`, selectionStart: 2 } });
    fireEvent.click(screen.getByRole("option", { name: /^Backend, agent team/ }));
    expect(task()).toHaveValue(SECRET);
    await afterDebounce();
    expect(useDraftStore.getState().drafts).toEqual({});
    expectNothingSent();
  });

  it("opens a box that writes to a running lead picked", async () => {
    const key = await startLead("Sync rewrite");
    await show({ thread: true });
    type("@sync r");
    press("Enter");
    expect(screen.getByRole("textbox", { name: "Message for Sync rewrite" })).toHaveFocus();
    expect(useLeadBoxStore.getState().boxes[THREAD_KEY]).toMatchObject({
      sessionKey: key,
      projectId: "relay",
      teamId: "t1",
      text: "",
    });
    expectNothingSent();
  });

  it("offers people alone in the middle of a sentence, as before", async () => {
    await show();
    type("ask @al");
    expect(options()).toEqual(["AAlice@alice"]);
    press("Enter");
    expect(field()).toHaveValue("ask @alice ");
    type("ask @front");
    expect(options()).toEqual([]);
  });

  it("closes on a space after a whole name and on Escape", async () => {
    await show();
    type("@backend");
    expect(options()).toHaveLength(1);
    type("@backend ");
    expect(options()).toEqual([]);
    type("@back");
    press("Escape");
    expect(options()).toEqual([]);
    expect(field()).toHaveValue("@back");
  });

  it("does not stay open over another conversation", async () => {
    useDraftStore.setState({ drafts: { "conv-2": "@fro" } });
    const { go } = await show();
    type("@fro");
    expect(options()).toHaveLength(1);
    go({ conversationId: "conv-2" });
    expect(field()).toHaveValue("@fro");
    expect(options()).toEqual([]);
  });

  it.each([
    ["on the web", "web", {}, {}],
    ["in a direct message", "desktop", {}, { conversationType: ConversationTypeEnum.DIRECT }],
    ["in an encrypted channel", "desktop", { encrypted: true }, {}],
  ] satisfies [string, string, Where, Partial<ConversationSummary>][])(
    "offers people alone %s",
    async (_what, platform, where, conversation) => {
      runtime.platform = platform;
      serve(conversation);
      await show(where);
      type("@al");
      expect(options()).toEqual(["AAlice@alice"]);
    },
  );

  it("shows invisible characters in the names", async () => {
    useProjectsStore.setState({
      projects: [
        makeProject(
          "x",
          "X",
          {},
          {
            teams: { on: true, teams: [makeTeam("t9", "Zed\u202Eb")] },
          },
        ),
      ],
    });
    await show();
    type("@zed");
    expect(options()).toEqual(["Zed⟦U+202E⟧bStart a lead in X"]);
  });
});

describe("Composer: a message that starts with a team's name", () => {
  const LINE = `@Front end, ${SECRET}`;

  /** Types `line`, presses Enter and waits for the question. */
  async function hold(line = LINE, where: Where = {}) {
    const view = await show(where);
    type(line);
    press("Enter");
    expect(dialog()).toBeInTheDocument();
    return view;
  }

  it("is held, with nothing chosen, until the person says to post it as it is", async () => {
    await hold();
    expect(screen.getByRole("dialog", { name: "Post this, or start a lead?" })).toHaveFocus();
    expect(dialog()).toHaveTextContent(
      '"Front end" is your agent team. People in #general would see this message.',
    );
    press("Enter", field());
    fireEvent.keyDown(dialog(), { key: "Enter" });
    await settle();
    expectNothingSent();
    expect(field()).toHaveValue(LINE);
    const post = screen.getByRole("button", { name: "Post in #general" });
    fireEvent.click(post);
    fireEvent.click(post);
    await settle();
    expect(sentTexts()).toEqual([LINE]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveValue("");
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["Cancel", () => answer("Cancel")],
  ])("keeps the text and the focus on %s", async (_how, close) => {
    await hold();
    close();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveValue(LINE);
    expect(field()).toHaveFocus();
    await settle();
    expectNothingSent();
    press("Enter");
    expect(dialog()).toBeInTheDocument();
  });

  it("becomes a lead's task, in a thread too", async () => {
    await hold(LINE, { thread: true });
    answer("Start a lead");
    expect(task()).toHaveValue(SECRET);
    expect(task()).toHaveFocus();
    expect(useLeadBoxStore.getState().boxes[THREAD_KEY]).toMatchObject({ teamId: "t2" });
    await afterDebounce();
    expectNothingSent();
    expect(useDraftStore.getState().drafts).toEqual({});
  });

  it("is held when sent with the button, and asks again after a send that failed", async () => {
    serve();
    const answers = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((doc: unknown, vars: unknown) =>
      String(doc).includes("mutation SendMessage")
        ? Promise.reject(new Error("no"))
        : answers(doc, vars),
    );
    await show();
    type(LINE);
    fireEvent.submit(field().closest("form")!);
    expect(dialog()).toBeInTheDocument();
    await settle();
    expectNothingSent();
    answer("Post in #general");
    await settle();
    expect(sentTexts()).toEqual([LINE]);
    expect(field()).toHaveValue(LINE);
    press("Enter");
    expect(dialog()).toBeInTheDocument();
    expect(sentTexts()).toHaveLength(1);
  });

  it("does nothing but close when the text changed meanwhile", async () => {
    await hold();
    type(`@Front end ${SECRET} tomorrow`);
    answer("Post in #general");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveValue(`@Front end ${SECRET} tomorrow`);
    expectNothingSent();
  });

  it("drops the question with the conversation it was asked in", async () => {
    const { go } = await hold();
    go({ conversationId: "conv-2" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await settle();
    expectNothingSent();
  });

  it("offers each team of the name and the running lead of it", async () => {
    useProjectsStore.setState((state) => ({
      projects: [
        ...state.projects,
        makeProject(
          "site",
          "Site",
          {},
          {
            teams: { on: true, teams: [makeTeam("t3", "backend")] },
          },
        ),
      ],
    }));
    const key = await startLead("Backend");
    await hold(`@BACKEND ${SECRET}`);
    expect(
      screen
        .getAllByRole("button")
        .flatMap((button) =>
          dialog().contains(button) ? [button.textContent || button.ariaLabel] : [],
        ),
    ).toEqual([
      "Close",
      "Cancel",
      "Post in #general",
      "Write to the lead",
      "Start a lead in Relay",
      "Start a lead in Site",
    ]);
    answer("Write to the lead");
    expect(screen.getByRole("textbox", MESSAGE)).toHaveValue(SECRET);
    expect(useLeadBoxStore.getState().boxes["conv-1"].sessionKey).toBe(key);
    expectNothingSent();
  });

  it("is held for a running lead alone, without any team", async () => {
    await startLead("Sync rewrite");
    await hold(`@sync rewrite: ${SECRET}`);
    expect(dialog()).toHaveTextContent('"sync rewrite" is your running lead.');
    expect(screen.queryByRole("button", { name: /^Start a lead/ })).toBeNull();
    answer("Write to the lead");
    expect(screen.getByRole("textbox", MESSAGE)).toHaveValue(SECRET);
    expectNothingSent();
  });

  it.each(["Start a lead", "Write to the lead"])("keeps files and text on %s", async (button) => {
    await startLead("Backend");
    await show();
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["x"], "a.txt")] } });
    type(`@backend ${SECRET}`);
    press("Enter");
    answer(button);
    expect(toast.info).toHaveBeenCalledWith("Leads can't get files yet. Remove the files first.");
    expect(field()).toHaveValue(`@backend ${SECRET}`);
    expect(screen.getByText("a.txt")).toBeInTheDocument();
    expect(useLeadBoxStore.getState().boxes).toEqual({});
    expectNothingSent();
  });

  describe("that is a person's too", () => {
    beforeEach(() => {
      useProjectsStore.setState({
        projects: [
          makeProject(
            "relay",
            "Relay",
            {},
            {
              teams: { on: true, teams: [makeTeam("t1", "Alice"), makeTeam("t2", "Me Myself")] },
            },
          ),
        ],
      });
    });

    it("asks who is meant, and mentions the person for that send only", async () => {
      await hold(`@ALICE ${SECRET}`);
      expect(screen.getByRole("dialog", { name: 'Who is "ALICE"?' })).toHaveTextContent(
        "Alice is a person here and ALICE is your agent team.",
      );
      expect(screen.queryByRole("button", { name: /^Post in/ })).toBeNull();
      answer("Mention Alice");
      await settle();
      expect(sentTexts()).toEqual([`<@u-alice> ${SECRET}`]);
      type("@ALICE again");
      press("Enter");
      expect(dialog()).toBeInTheDocument();
    });

    it("is not held for a person picked from the list", async () => {
      await show();
      type("@ali");
      press("Enter");
      expect(field()).toHaveValue("@alice ");
      type("@alice hello");
      press("Enter");
      await settle();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(sentTexts()).toEqual(["<@u-alice> hello"]);
    });

    it("does not offer a mention where the name runs on", async () => {
      await hold(`@alice:${SECRET}`);
      expect(screen.queryByRole("button", { name: /^Mention/ })).toBeNull();
      expect(screen.getByRole("button", { name: "Post in #general" })).toBeInTheDocument();
      expectNothingSent();
    });
  });

  it("is held while the conversation is still loading", async () => {
    const answers = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((doc: unknown, vars: unknown) =>
      String(doc).includes("query Conversation(") ? new Promise(() => {}) : answers(doc, vars),
    );
    await hold();
    await settle();
    expectNothingSent();
  });

  it.each([
    ["@here please look"],
    ["@nobody hello"],
    ["@front-end hello"],
    ["about @Front end hello"],
  ])("sends %s as any message", async (line) => {
    useProjectsStore.setState((state) => ({
      projects: [
        ...state.projects,
        makeProject("h", "H", {}, { teams: { on: true, teams: [makeTeam("t8", "Here")] } }),
      ],
    }));
    await show();
    type(line);
    press("Enter");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sentTexts()).toEqual([line]);
  });

  it.each([
    ["on the web", "web", {}, {}],
    ["in a direct message", "desktop", {}, { conversationType: ConversationTypeEnum.DIRECT }],
    ["in a group", "desktop", {}, { conversationType: ConversationTypeEnum.GROUP_DIRECT }],
    ["in an encrypted channel", "desktop", { encrypted: true }, { encryptedAt: "2026-12-01" }],
  ] satisfies [string, string, Where, Partial<ConversationSummary>][])(
    "is not held %s",
    async (_what, platform, where, conversation) => {
      runtime.platform = platform;
      serve(conversation);
      await show(where);
      type(LINE);
      press("Enter");
      await settle();
      expect(screen.queryByRole("dialog")).toBeNull();
      if (where.encrypted) expect(sendEncrypted).toHaveBeenCalledOnce();
      else expect(sentTexts()).toEqual([LINE]);
    },
  );
});

describe("Composer: typing for a lead", () => {
  /** How often typing was announced after `text` was put in the box of a direct message. */
  async function announcedFor(text: string): Promise<number> {
    serve({ conversationType: ConversationTypeEnum.DIRECT });
    await show();
    fireEvent.change(field(), { target: { value: text, selectionStart: text.length } });
    await settle();
    return callsTo(requestMock, "mutation StartTyping").length;
  }

  it.each([
    ["@front end fix", 0],
    ["@Backend", 0],
    ["@front", 1],
    ["@alice hello", 1],
  ])("announces %s %i times", async (text, times) => {
    expect(await announcedFor(text)).toBe(times);
  });

  it("announces a name that a person has too", async () => {
    useProjectsStore.setState({
      projects: [
        makeProject("a", "A", {}, { teams: { on: true, teams: [makeTeam("t1", "Alice")] } }),
      ],
    });
    expect(await announcedFor("@alice hello")).toBe(1);
  });
});
