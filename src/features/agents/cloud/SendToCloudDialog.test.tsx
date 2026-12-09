import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ipc = vi.hoisted(() => ({
  githubAccount: vi.fn(),
  claudeRoutines: vi.fn(),
  startGithubTask: vi.fn(),
  fireClaudeRoutine: vi.fn(),
}));
vi.mock("./cloudAgentsIpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./cloudAgentsIpc")>()),
  ...ipc,
}));
const chat = vi.hoisted(() => ({ postAsUser: vi.fn() }));
vi.mock("../../plugins/chat/appMessageService", () => chat);
const notices = vi.hoisted(() => ({ notifyCloudTask: vi.fn() }));
vi.mock("./cloudTaskNotices", () => notices);
vi.mock("../../../shared/toast", () => ({
  toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

import { queryKeys } from "../../../core/query/keys";
import type { MessageItem, MessagesPage } from "../../../core/types/messages";
import { toast } from "../../../shared/toast";
import { useShellStore } from "../../../shell/state/useShellStore";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { CloudAgentError } from "./cloudAgentsIpc";
import { buildCloudPrompt } from "./cloudPrompt";
import { LINK_NOT_POSTED, NOTHING_SET_UP, SendToCloudHost } from "./SendToCloudDialog";
import { useCloudTasksStore } from "./useCloudTasksStore";
import { closeSendToCloud, openSendToCloud, type SendToCloudSubject } from "./useSendToCloudStore";

const WS = "ws-1";
const CONV = "conv-1";
const SUBJECT: SendToCloudSubject = {
  workspaceId: WS,
  workspaceName: "Acme Labs",
  conversationId: CONV,
  channelName: "backend",
  messageId: "m3",
};

function message(id: string, authorId: string, name: string, minute: number, text: string) {
  return {
    id,
    serverId: WS,
    conversationId: CONV,
    authorId,
    author: { id: authorId, username: name.toLowerCase(), displayName: name, avatarUrl: null },
    text,
    hasAttachments: false,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    sentAt: `2026-12-09T10:0${minute}:00Z`,
  } as unknown as MessageItem;
}

const MESSAGES = [
  message("m1", "u-anna", "Anna", 2, "Login on Safari loops back."),
  message("m2", "u-petr", "Petr", 5, "Probably session.ts​: the cookie"),
  message("m3", "u-me", "Kuba", 7, "Agreed."),
];

const QUOTES = [
  { id: "m1", author: "Anna", sentAt: MESSAGES[0].sentAt, text: MESSAGES[0].text },
  { id: "m2", author: "Petr", sentAt: MESSAGES[1].sentAt, text: MESSAGES[1].text },
  { id: "m3", author: "Kuba", sentAt: MESSAGES[2].sentAt, text: MESSAGES[2].text },
];

function textFor(instruction: string, quotes = QUOTES): string {
  return buildCloudPrompt({
    instruction,
    workspaceName: "Acme Labs",
    channelName: "backend",
    messages: quotes,
  });
}

const zone = process.env.TZ;

function renderHost(subject: SendToCloudSubject | null = SUBJECT) {
  const qc = new QueryClient();
  const page: MessagesPage = {
    items: MESSAGES,
    next: null,
    prev: null,
    pageInfo: { hasNext: false, hasPrev: false },
  };
  qc.setQueryData(queryKeys.messages(WS, CONV), { pages: [page], pageParams: [null] });
  openSendToCloud(subject);
  return render(
    <QueryClientProvider client={qc}>
      <SendToCloudHost />
    </QueryClientProvider>,
  );
}

function user() {
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

/** Waits out the one second the Send button ignores clicks. */
async function arm() {
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
}

beforeEach(() => {
  process.env.TZ = "UTC";
  vi.useFakeTimers({ shouldAdvanceTime: true });
  useAuthStore.setState({ session: { userId: "u-me" } } as never);
  ipc.githubAccount.mockResolvedValue({ login: "kuba-dev" });
  ipc.claudeRoutines.mockResolvedValue([]);
  ipc.startGithubTask.mockResolvedValue({
    id: "t1",
    htmlUrl: "https://github.com/acme/app/tasks/t1",
    state: "queued",
    pullRequestOpened: false,
    errorMessage: null,
  });
  chat.postAsUser.mockResolvedValue("posted");
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
  closeSendToCloud();
  useCloudTasksStore.setState({ tasks: [], targetByChannel: {} });
  useShellStore.getState().reset();
  vi.clearAllMocks();
});

/** Fills the Copilot fields and the instruction. */
async function fillCopilot(u: ReturnType<typeof user>, instruction = "Fix it") {
  await u.type(await screen.findByLabelText("Repository"), "acme/app");
  await u.type(screen.getByLabelText("What should it do?"), instruction);
}

describe("SendToCloudDialog", () => {
  it("offers Settings when no cloud agent is set up", async () => {
    ipc.githubAccount.mockResolvedValue(null);
    renderHost();
    expect(await screen.findByText(NOTHING_SET_UP)).toBeInTheDocument();
    await user().click(screen.getByRole("button", { name: "Open Settings" }));
    expect(useShellStore.getState().mainSurface).toEqual({ kind: "settings", tab: "agents" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows why it can't read what is set up", async () => {
    ipc.githubAccount.mockRejectedValue(
      new CloudAgentError({ kind: "vault", message: "the vault is locked" }),
    );
    ipc.claudeRoutines.mockRejectedValue(
      new CloudAgentError({ kind: "vault", message: "the vault is locked" }),
    );
    renderHost();
    expect(await screen.findByRole("alert")).toHaveTextContent("the vault is locked");
  });

  it("reviews the exact text, then sends it to Copilot after a second", async () => {
    const u = user();
    renderHost();
    const review = await screen.findByRole("button", { name: "Review" });
    expect(review).toBeDisabled();
    expect(screen.getByText("3 messages from #backend go with it")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /GitHub Copilot/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Claude Code/ })).toBeDisabled();

    await u.type(screen.getByLabelText("Repository"), "acme");
    await u.type(screen.getByLabelText("What should it do?"), "Fix it");
    expect(screen.getByText("Write it as owner/repo.")).toBeInTheDocument();
    expect(review).toBeDisabled();
    await u.type(screen.getByLabelText("Repository"), "/app");
    expect(review).toBeEnabled();
    await u.click(review);

    const pre = await screen.findByLabelText("Text that will be sent");
    expect(pre.textContent).toBe(showInvisibleCharacters(textFor("Fix it")));
    expect(pre.textContent).toContain("session.ts⟦U+200B⟧: the cookie");
    expect(screen.getByRole("note")).toHaveTextContent(
      "This text goes to GitHub, including what Anna and Petr wrote. RIM can't take it back, and what GitHub does with it is up to them.",
    );
    expect(screen.getByText("acme/app · default branch")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    const send = screen.getByRole("button", { name: "Send to Copilot" });
    expect(send).toBeDisabled();
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(send).toBeDisabled();
    await arm();
    expect(send).toBeEnabled();
    await u.click(send);

    expect(ipc.startGithubTask).toHaveBeenCalledWith({
      owner: "acme",
      repo: "app",
      prompt: textFor("Fix it"),
      baseRef: null,
      createPullRequest: true,
    });
    const { tasks, targetByChannel } = useCloudTasksStore.getState();
    expect(tasks[0]).toMatchObject({
      key: "github:t1",
      provider: "github",
      agentLabel: "GitHub Copilot",
      owner: "acme",
      repo: "app",
      taskId: "t1",
      link: "https://github.com/acme/app/tasks/t1",
      firstLine: "Fix it",
      channel: { workspaceId: WS, conversationId: CONV, name: "backend" },
      state: "queued",
    });
    expect(targetByChannel[CONV]).toEqual({
      provider: "github",
      owner: "acme",
      repo: "app",
      baseRef: null,
    });
    expect(chat.postAsUser).not.toHaveBeenCalled();
    expect(notices.notifyCloudTask).toHaveBeenCalledWith({ kind: "sent", task: tasks[0] });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("posts a link in the channel when asked", async () => {
    const u = user();
    renderHost();
    await fillCopilot(u);
    await u.click(screen.getByLabelText("Post a link in #backend when it starts"));
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByText("Posts a link")).toBeInTheDocument();
    await arm();
    await u.click(screen.getByRole("button", { name: "Send to Copilot" }));
    expect(chat.postAsUser).toHaveBeenCalledWith({
      workspaceId: WS,
      conversationId: CONV,
      body: "Sent to GitHub Copilot: Fix it\nhttps://github.com/acme/app/tasks/t1",
      threadId: null,
      encrypted: false,
    });
  });

  it("warns when the link couldn't be posted", async () => {
    chat.postAsUser.mockRejectedValue(new Error("offline"));
    const u = user();
    renderHost();
    await fillCopilot(u);
    await u.click(screen.getByLabelText("Post a link in #backend when it starts"));
    await u.click(screen.getByRole("button", { name: "Review" }));
    await arm();
    await u.click(screen.getByRole("button", { name: "Send to Copilot" }));
    await act(async () => {});
    expect(toast.warning).toHaveBeenCalledWith(LINK_NOT_POSTED);
  });

  it("keeps the text and says why when sending fails", async () => {
    ipc.startGithubTask.mockRejectedValue(new CloudAgentError({ kind: "forbidden", message: "" }));
    const u = user();
    renderHost();
    await fillCopilot(u);
    await u.click(screen.getByRole("button", { name: "Review" }));
    await arm();
    await u.click(screen.getByRole("button", { name: "Send to Copilot" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "GitHub refused it. Copilot's cloud agent isn't available for acme/app with this token: check your Copilot plan and the token's repositories.",
    );
    expect(screen.getByLabelText("Text that will be sent").textContent).toBe(
      showInvisibleCharacters(textFor("Fix it")),
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(useCloudTasksStore.getState().tasks).toEqual([]);
  });

  it("starts a Claude Code routine with the text", async () => {
    ipc.githubAccount.mockResolvedValue(null);
    ipc.claudeRoutines.mockResolvedValue([
      { id: "trig_1", name: "Fix bugs", repos: "rim-ui" },
      { id: "trig_2", name: "Triage", repos: "" },
    ]);
    ipc.fireClaudeRoutine.mockResolvedValue({
      sessionId: "s-1",
      sessionUrl: "https://claude.ai/code/s-1",
    });
    const u = user();
    renderHost();
    expect(await screen.findByRole("radio", { name: /Claude Code/ })).toBeChecked();
    expect(screen.getByText("2 routines")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /GitHub Copilot/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Set up in Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    await u.click(screen.getByRole("radio", { name: "Triage" }));
    await u.type(screen.getByLabelText("What should it do?"), "Find the flake");
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("heading", { name: "Send this to Claude Code?" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("This text goes to Anthropic");
    await arm();
    await u.click(screen.getByRole("button", { name: "Send to Claude" }));
    expect(ipc.fireClaudeRoutine).toHaveBeenCalledWith("trig_2", textFor("Find the flake"));
    expect(useCloudTasksStore.getState().tasks[0]).toMatchObject({
      key: "claude:s-1",
      agentLabel: "Claude Code · Triage",
      routineId: "trig_2",
      link: "https://claude.ai/code/s-1",
      state: "started",
    });
    expect(useCloudTasksStore.getState().targetByChannel[CONV]).toEqual({
      provider: "claude",
      routineId: "trig_2",
    });
  });

  it("leaves a removed message out of the text, and names only the others", async () => {
    const u = user();
    renderHost();
    await fillCopilot(u);
    await u.click(
      screen.getByRole("button", { name: "Remove Petr's message from 2026-12-09 10:05" }),
    );
    expect(screen.getByText("2 messages from #backend go with it")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByLabelText("Text that will be sent").textContent).toBe(
      textFor("Fix it", [QUOTES[0], QUOTES[2]]),
    );
    expect(screen.getByRole("note")).toHaveTextContent("including what Anna wrote.");
  });

  it("says when only the person's own words go", async () => {
    const u = user();
    renderHost();
    await fillCopilot(u);
    const list = screen.getByRole("list", { name: "Messages that go with it" });
    for (const button of within(list).getAllByRole("button").slice(0, 2)) await u.click(button);
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("note")).toHaveTextContent(
      "This text goes to GitHub. RIM can't take it back.",
    );
  });

  it("disables Review over the limit and says so", async () => {
    const u = user();
    renderHost();
    await u.type(await screen.findByLabelText("Repository"), "acme/app");
    fireEvent.change(screen.getByLabelText("What should it do?"), {
      target: { value: "x".repeat(65_536) },
    });
    expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
    const length = Array.from(textFor("x".repeat(65_536))).length.toLocaleString("en-US");
    expect(
      screen.getByText(`Too long: ${length} of 65,536 characters. Remove some messages.`),
    ).toBeInTheDocument();
  });

  it("keeps every field on Back", async () => {
    const u = user();
    renderHost();
    await fillCopilot(u);
    await u.type(screen.getByLabelText("Branch"), "dev");
    await u.click(screen.getByRole("switch", { name: "Open a pull request when it's done" }));
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByText("Leaves the changes on a branch")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Repository")).toHaveValue("acme/app");
    expect(screen.getByLabelText("Branch")).toHaveValue("dev");
    expect(screen.getByLabelText("What should it do?")).toHaveValue("Fix it");
    expect(
      screen.getByRole("switch", { name: "Open a pull request when it's done" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  it("fills the channel's remembered repository", async () => {
    useCloudTasksStore.getState().rememberTarget(CONV, {
      provider: "github",
      owner: "acme",
      repo: "app",
      baseRef: "dev",
    });
    renderHost();
    expect(await screen.findByLabelText("Repository")).toHaveValue("acme/app");
    expect(screen.getByLabelText("Branch")).toHaveValue("dev");
    expect(screen.getByText("Remembered for #backend on this computer.")).toBeInTheDocument();
  });

  it("quotes nothing and posts nothing for a new task", async () => {
    const u = user();
    renderHost(null);
    await fillCopilot(u);
    expect(screen.queryByText(/go with it/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Post a link/)).not.toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByLabelText("Text that will be sent").textContent).toBe("Fix it");
    await arm();
    await u.click(screen.getByRole("button", { name: "Send to Copilot" }));
    expect(useCloudTasksStore.getState().tasks[0].channel).toBeNull();
    expect(useCloudTasksStore.getState().targetByChannel).toEqual({});
  });
});
