import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { createTestQueryClient } from "../../../test/utils";
import { closeSendToCloud, useSendToCloudStore } from "../../agents/cloud/useSendToCloudStore";
import type { MessageItem } from "../../../core/types/messages";
import {
  CommandInitiator,
  CommandSensitivity,
  ConversationTypeEnum,
  ServerMemberRoleGql,
} from "../../../core/graphql/generated/schema-types";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { backendCommand, paletteInput, serveHostCommands } from "../../../test/clickCommands";
import {
  callsTo,
  graphqlError,
  makeConversation,
  routeRequests,
} from "../../conversations/__fixtures__/conversations";
import type { ConversationSummary } from "../../conversations/types";

const requestMock = vi.fn();

vi.mock("../../../core/graphql/client", () => ({
  graphqlClient: {
    request: (...args: unknown[]) => requestMock(...args),
  },
}));
const platform = vi.hoisted(() => ({ current: "web" }));
vi.mock("../../../core/runtime/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../core/runtime/runtime")>()),
  detectPlatform: () => platform.current,
}));
vi.mock("../../../shared/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));
const pluginCommands = vi.hoisted(() => ({ list: [] as { id: string; title: string }[] }));
vi.mock("../../plugins/api/usePluginCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../plugins/api/usePluginCommands")>()),
  usePluginContextMenuCommands: () => pluginCommands.list,
}));

// The plugins' message actions are recorded here; every other command runs as the app runs it.
const dispatched = vi.hoisted(() => vi.fn());
vi.mock("../../commands/runtime/commandDispatcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../commands/runtime/commandDispatcher")>();
  return {
    ...actual,
    dispatchCommand: (...args: Parameters<typeof actual.dispatchCommand>) =>
      args[0].id.startsWith("plugin.") ? dispatched(...args) : actual.dispatchCommand(...args),
  };
});

import { toast } from "../../../shared/toast";
import { ConfirmCommandModal } from "../../agent/components/ConfirmCommandModal";
import { useConfirmationModalStore } from "../../agent/state/confirmationModalStore";
import { useContextMenu } from "../../../shared/ui/contextMenu/useContextMenu";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useUnreadStore } from "../../conversations/state/useUnreadStore";
import { QUICK_REACTIONS, useMessageContextMenu } from "./useMessageContextMenu";
import { useShellStore } from "../../../shell/state/useShellStore";
import { resetAskAgent, useAskAgentStore } from "../../agents/state/useAskAgentStore";
import {
  useSelectedMessageStore,
  type SelectedMessageActions,
} from "../state/useSelectedMessageStore";

const challenge = { token: "tok-1", argsHash: "hash-1", expiresAt: "2999-01-01T00:00:00Z" };
const deleteContext = { workspaceId: "ws-1", conversationId: "conv-1", selectedMessageId: "msg-1" };

const DELETE = backendCommand("chat.delete_message", {
  title: "Delete message",
  requiredContext: ["workspace", "conversation", "selected_message"],
  dangerous: true,
  sensitivity: CommandSensitivity.RESTRICTED,
});
const REPORT = backendCommand("chat.report_message", {
  title: "Report Message",
  requiredContext: ["workspace", "conversation", "selected_message"],
});
const TOGGLE_REACTION = backendCommand("chat.toggle_reaction", { title: "Toggle reaction" });
const PIN = backendCommand("chat.pin_message", { title: "Pin message" });
const UNPIN = backendCommand("chat.unpin_message", { title: "Unpin message" });

/** The `executeCommand` inputs sent so far. */
function executed(): Record<string, unknown>[] {
  return callsTo(requestMock, "mutation ExecuteCommand").map(
    (variables) => variables.input as Record<string, unknown>,
  );
}

/** Lists the message commands on the workspace's server, where the menu looks them up. */
function serveMessageCommands() {
  serveHostCommands("ws-1", [DELETE, REPORT, TOGGLE_REACTION, PIN, UNPIN]);
}

afterEach(() => {
  queryClient.clear();
  useSelectedMessageStore.setState({ selections: {}, actions: {} });
});

/** `ExecuteCommand` answers: held for confirmation first, then `then` for the confirmed re-send. */
function heldThen(then: () => unknown) {
  let calls = 0;
  return () => {
    calls += 1;
    if (calls > 1) return then();
    return {
      executeCommand: {
        status: "CONFIRMATION_REQUIRED",
        message: "confirmation required for dangerous command",
        payload: null,
        followUpCommands: [],
        confirmationRequired: challenge,
      },
    };
  };
}

function serve(role: ServerMemberRoleGql, extra: Record<string, () => unknown> = {}) {
  serveMessageCommands();
  routeRequests(requestMock, {
    "query Server(": () => ({ server: { id: "ws-1", name: "Acme", viewerRole: role } }),
    "mutation ExecuteCommand": () => ({
      executeCommand: { status: "SUCCESS", message: "message deleted", payload: null },
    }),
    ...extra,
  });
}

const onForward = vi.fn();

/** A message row with the conversation's message menu on it. */
function MessageRow({
  isOwnMessage,
  message,
  threadId,
  onReply,
  onEdit,
}: {
  isOwnMessage: boolean | undefined;
  message?: MessageItem;
  threadId?: string;
  onReply?: (messageId: string) => void;
  onEdit?: (messageId: string) => void;
}) {
  const contextMenu = useContextMenu();
  const messageMenu = useMessageContextMenu({
    workspaceId: "ws-1",
    conversationId: "conv-1",
    onForward,
    onReply,
    onEdit,
    threadId,
  });
  const target = {
    messageId: "msg-1",
    messageText: "hello",
    isOwnMessage,
    isPinned: false,
    hasThread: false,
    message,
  };
  return (
    <>
      <div
        data-testid="row"
        data-message-id="msg-1"
        tabIndex={0}
        {...contextMenu.bind(() => messageMenu.getItems(target))}
      >
        <span data-testid="text">hello world</span>
      </div>
      <div data-testid="other">elsewhere</div>
      {contextMenu.menu}
      {messageMenu.dialog}
    </>
  );
}

/** Renders the row, waits for the viewer's role, and opens the menu with a right click. */
async function renderMenu(
  role: ServerMemberRoleGql,
  isOwnMessage: boolean | undefined,
  message?: MessageItem,
  threadId?: string,
  onReply?: (messageId: string) => void,
  onEdit?: (messageId: string) => void,
) {
  const qc = createTestQueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MessageRow
        isOwnMessage={isOwnMessage}
        message={message}
        threadId={threadId}
        onReply={onReply}
        onEdit={onEdit}
      />
      <ConfirmCommandModal />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(qc.getQueryData<{ viewerRole: string }>(queryKeys.server("ws-1"))?.viewerRole).toBe(
      role,
    ),
  );
  fireEvent.contextMenu(screen.getByTestId("row"));
  return { qc };
}

function menuIsOpen(): boolean {
  return screen.queryByRole("menu") !== null;
}

function labels(): string[] {
  return screen.getAllByRole("menuitem").map((el) => el.textContent ?? "");
}

describe("useMessageContextMenu — report and delete", () => {
  beforeEach(() => {
    requestMock.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.info).mockReset();
    useConfirmationModalStore.getState().reset();
  });

  it("lists the actions in order, the plugins' message actions last", async () => {
    pluginCommands.list = [{ id: "plugin.translate", title: "Translate" }];
    try {
      serve(ServerMemberRoleGql.MODERATOR);
      await renderMenu(ServerMemberRoleGql.MODERATOR, false);
      expect(labels()).toEqual([
        "Add reaction",
        "Copy text",
        "Reply in thread",
        "Forward…",
        "Pin message",
        "Report message…",
        "Delete message…",
        "Translate",
      ]);
      expect(screen.getByText("Moderation")).toBeInTheDocument();
    } finally {
      pluginCommands.list = [];
    }
  });

  it("offers Edit and Delete on the viewer's own message", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, true);
    expect(labels()).toEqual([
      "Add reaction",
      "Copy text",
      "Reply in thread",
      "Forward…",
      "Pin message",
      "Edit message",
      "Delete message…",
    ]);
    expect(screen.queryByText("Moderation")).not.toBeInTheDocument();
  });

  it("names the workspace in the report dialog and confirmation", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    const { qc } = await renderMenu(ServerMemberRoleGql.MEMBER, false);
    qc.setQueryData(queryKeys.myServers(), [{ id: "ws-1", name: "Acme", owner: null }]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    const dialog = screen.getByRole("dialog", { name: "Report message" });
    expect(within(dialog).getByText(/Moderators of Acme/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "spam" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Reported to the moderators of Acme"),
    );
  });

  it("offers Report but no Delete on someone else's message to a member", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    expect(labels()).toContain("Report message…");
    expect(labels()).not.toContain("Delete message…");
  });

  it("offers no Report on the viewer's own message", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, true);
    expect(labels()).not.toContain("Report message…");
    expect(labels().filter((l) => l === "Delete message…")).toHaveLength(1);
  });

  it("reports with a required reason and confirms with a toast", async () => {
    serve(ServerMemberRoleGql.GUEST);
    await renderMenu(ServerMemberRoleGql.GUEST, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));

    const dialog = screen.getByRole("dialog", { name: "Report message" });
    const submit = within(dialog).getByRole("button", { name: "Report" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Reason"), {
      target: { value: "  harassment " },
    });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Message reported to the moderators"),
    );
    expect(menuIsOpen()).toBe(false);
    // The report command on that message, as the palette sends it with the same reason; the
    // dialog was the person's confirmation.
    expect(executed()).toEqual([
      await paletteInput(REPORT, deleteContext, { reason: "harassment" }),
    ]);
    expect(useConfirmationModalStore.getState().request).toBeNull();
  });

  it("shows a refused report inline and keeps the dialog open", async () => {
    serve(ServerMemberRoleGql.MEMBER, {
      "mutation ExecuteCommand": () => {
        throw graphqlError("VALIDATION", "reason is too long");
      },
    });
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "spam" } });
    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    const dialog = screen.getByRole("dialog", { name: "Report message" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("reason is too long");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says a report in a DM goes to the people who run the server", async () => {
    useRelayStore.setState({ info: { serverId: "rims1_relay", roles: [], directSpaceId: "ws-1" } });
    try {
      serve(ServerMemberRoleGql.GUEST);
      await renderMenu(ServerMemberRoleGql.GUEST, false);
      fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));

      const dialog = screen.getByRole("dialog", { name: "Report message" });
      expect(dialog).toHaveTextContent("The people who run the server this conversation is on");
      expect(dialog).not.toHaveTextContent("Moderators of this workspace");
      fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "spam" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Report" }));
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith(
          "Message reported to the people who run the server",
        ),
      );
    } finally {
      useRelayStore.setState({ info: null });
    }
  });

  it("says the message was already reported and closes, without Retry", async () => {
    serve(ServerMemberRoleGql.MEMBER, {
      "mutation ExecuteCommand": () => {
        throw graphqlError("CONFLICT", "you already reported this message");
      },
    });
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "spam" } });
    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith("You already reported this message."),
    );
    expect(screen.queryByRole("dialog", { name: "Report message" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("lets a moderator delete someone else's message once the confirmation dialog is confirmed", async () => {
    serve(ServerMemberRoleGql.MODERATOR, {
      "mutation ExecuteCommand": heldThen(() => ({
        executeCommand: { status: "SUCCESS", message: "message deleted", payload: null },
      })),
    });
    await renderMenu(ServerMemberRoleGql.MODERATOR, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete message…" }));

    const dialog = await screen.findByRole("dialog", { name: "Confirm: Delete message" });
    expect(within(dialog).getByText(/as a moderator/)).toBeInTheDocument();
    expect(within(dialog).queryByTestId("initiator-chip")).not.toBeInTheDocument();
    const confirm = within(dialog).getByTestId("confirm-button");
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("verb-input"), { target: { value: "delete" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Message deleted"));
    const palette = await paletteInput(DELETE, deleteContext);
    expect(executed()).toEqual([
      { ...palette, initiator: CommandInitiator.CONTEXT_MENU },
      {
        ...palette,
        initiator: CommandInitiator.CONTEXT_MENU,
        confirmation: { inBandToken: { token: "tok-1", argsHash: "hash-1" } },
      },
    ]);
    expect(menuIsOpen()).toBe(false);
  });

  it("sends nothing more when the moderator cancels the confirmation", async () => {
    serve(ServerMemberRoleGql.OWNER, {
      "mutation ExecuteCommand": heldThen(() => {
        throw new Error("the re-send must not happen");
      }),
    });
    await renderMenu(ServerMemberRoleGql.OWNER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete message…" }));

    const dialog = await screen.findByRole("dialog", { name: "Confirm: Delete message" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(useConfirmationModalStore.getState().request).toBeNull());
    expect(
      screen.queryByRole("dialog", { name: "Confirm: Delete message" }),
    ).not.toBeInTheDocument();
    expect(callsTo(requestMock, "mutation ExecuteCommand")).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("toasts the server's message when a moderator delete fails", async () => {
    serve(ServerMemberRoleGql.OWNER, {
      "mutation ExecuteCommand": () => {
        throw graphqlError("NOT_FOUND", "not found");
      },
    });
    await renderMenu(ServerMemberRoleGql.OWNER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete message…" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Delete message: not found"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("deletes the viewer's own message with a plain Confirm, no typed verb", async () => {
    serve(ServerMemberRoleGql.MEMBER, {
      "mutation ExecuteCommand": heldThen(() => ({
        executeCommand: { status: "SUCCESS", message: "message deleted", payload: null },
      })),
    });
    await renderMenu(ServerMemberRoleGql.MEMBER, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete message…" }));

    const dialog = await screen.findByRole("dialog", { name: "Confirm: Delete message" });
    expect(within(dialog).queryByText(/as a moderator/)).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId("verb-input")).not.toBeInTheDocument();
    const confirm = within(dialog).getByTestId("confirm-button");
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(callsTo(requestMock, "mutation ExecuteCommand")).toHaveLength(2));
    expect(executed()[1]).toMatchObject({
      commandId: "chat.delete_message",
      commandContext: deleteContext,
      initiator: CommandInitiator.CONTEXT_MENU,
      confirmation: { inBandToken: { token: "tok-1", argsHash: "hash-1" } },
    });
  });
});

function encryptedMessage(e2ee: MessageItem["e2ee"]): MessageItem {
  return {
    id: "msg-1",
    serverId: "ws-1",
    conversationId: "conv-1",
    authorId: "u-bob",
    author: null,
    text: "hello",
    hasAttachments: false,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    sentAt: "2026-10-09T00:00:00Z",
    reactions: [],
    attachments: [],
    linkPreviews: [],
    e2ee,
  };
}

const CACHED_E2EE: NonNullable<MessageItem["e2ee"]> = {
  status: "decrypted",
  incarnation: 1,
  epoch: 3,
  senderDeviceId: "dev-bob",
  senderPrincipalId: "rimp1_bob",
  receipt: "cmVjZWlwdA",
  receiptKeyId: 2,
  sentAtUs: "1791504000123456",
  frankingKey: "a2V5",
  rev: 0,
  content: '{"body":"hello"}',
};

describe("useMessageContextMenu — reporting an encrypted message", () => {
  beforeEach(() => {
    requestMock.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.info).mockReset();
  });

  it("says the encrypted message was already reported and closes, without Retry", async () => {
    serve(ServerMemberRoleGql.MEMBER, {
      "mutation ReportEncryptedMessage": () => {
        throw graphqlError("CONFLICT", "you already reported this message");
      },
    });
    await renderMenu(ServerMemberRoleGql.MEMBER, false, encryptedMessage(CACHED_E2EE));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    const dialog = screen.getByRole("dialog", { name: "Report message" });
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "threats" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report" }));

    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith("You already reported this message."),
    );
    expect(screen.queryByRole("dialog", { name: "Report message" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("reports with the content, franking key and receipt from the cache row", async () => {
    serve(ServerMemberRoleGql.MEMBER, {
      "mutation ReportEncryptedMessage": () => ({ reportEncryptedMessage: true }),
    });
    await renderMenu(ServerMemberRoleGql.MEMBER, false, encryptedMessage(CACHED_E2EE));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    const dialog = screen.getByRole("dialog", { name: "Report message" });
    expect(dialog).toHaveTextContent("sends its exact content and attachments to the server");
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: " threats " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Report" }));

    await waitFor(() =>
      expect(callsTo(requestMock, "mutation ReportEncryptedMessage")).toEqual([
        {
          input: {
            serverId: "ws-1",
            conversationId: "conv-1",
            messageId: "msg-1",
            reason: "threats",
            content: "eyJib2R5IjoiaGVsbG8ifQ",
            frankingKey: "a2V5",
            receipt: "cmVjZWlwdA",
            receiptKeyId: 2,
            senderUserId: "u-bob",
            senderDeviceId: "dev-bob",
            sentAtUs: "1791504000123456",
          },
        },
      ]),
    );
    expect(callsTo(requestMock, "mutation ReportMessage(")).toHaveLength(0);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Message reported to the moderators"),
    );
  });

  it.each([
    ["a placeholder", { ...CACHED_E2EE, status: "undecryptable" as const }, /could not decrypt/],
    ["an unverified message", { ...CACHED_E2EE, status: "invalid" as const }, /not be verified/],
  ])("refuses to report %s and says why", async (_name, e2ee, why) => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, encryptedMessage(e2ee));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report message…" }));
    const dialog = screen.getByRole("dialog", { name: "Report message" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent(why);
    expect(within(dialog).queryByLabelText("Reason")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Report" })).toBeDisabled();
  });
});

/** Registers a main message list for `conv-1` whose actions are mocks. */
function listActions() {
  const actions = {
    conversationId: "conv-1",
    textOf: vi.fn(() => "hello"),
    reply: vi.fn(() => true),
    edit: vi.fn(() => true),
    report: vi.fn(() => true),
    forward: vi.fn(() => true),
    deleteAttachment: vi.fn(() => false),
    select: vi.fn(() => false),
    toggleFold: vi.fn(() => false),
  } satisfies SelectedMessageActions;
  useSelectedMessageStore.getState().setActions(actions);
  return actions;
}

/** Makes `range` the document's only selection. */
function select(range: Range) {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

describe("useMessageContextMenu — reactions, copying and the thread panel", () => {
  beforeEach(() => {
    requestMock.mockReset();
    onForward.mockReset();
    dispatched.mockReset();
    dispatched.mockResolvedValue(null);
    vi.mocked(toast.success).mockReset();
    window.getSelection()?.removeAllRanges();
  });

  it("toggles a quick reaction from the Add reaction submenu", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Add reaction" }));
    const submenu = screen.getByRole("menu", { name: "Add reaction" });
    expect(
      within(submenu)
        .getAllByRole("menuitem")
        .map((el) => el.textContent),
    ).toEqual([...QUICK_REACTIONS]);
    fireEvent.click(within(submenu).getByRole("menuitem", { name: "🎉" }));

    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()).toEqual([
      {
        ...(await paletteInput(TOGGLE_REACTION, deleteContext, { emoji: "🎉" })),
        initiator: CommandInitiator.CONTEXT_MENU,
      },
    ]);
    expect(menuIsOpen()).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("acts on the message it was opened on, not the selected message or open conversation", async () => {
    useShellStore.setState({ selectedConversationId: "conv-2" });
    useSelectedMessageStore
      .getState()
      .select({ workspaceId: "ws-1", conversationId: "conv-2", messageId: "msg-9" });
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin message" }));

    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0]).toMatchObject({
      commandId: "chat.pin_message",
      commandContext: deleteContext,
      initiator: CommandInitiator.CONTEXT_MENU,
    });
    expect(executed()[0]).toEqual({
      ...(await paletteInput(PIN, deleteContext)),
      initiator: CommandInitiator.CONTEXT_MENU,
    });
  });

  it("pins and unpins in the thread panel with the thread as context", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, undefined, "thread-9");
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin message" }));

    await waitFor(() => expect(executed()).toHaveLength(1));
    expect(executed()[0]).toMatchObject({
      commandId: "chat.pin_message",
      commandContext: { ...deleteContext, threadId: "thread-9" },
    });
  });

  it("offers Copy selection while text of the message is selected, and copies only it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    expect(labels()).not.toContain("Copy selection");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    const text = screen.getByTestId("text").firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 5);
    select(range);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(labels().slice(1, 3)).toEqual(["Copy selection", "Copy text"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy selection" }));
    expect(writeText).toHaveBeenCalledWith("hello");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied to clipboard"));
  });

  it("offers no Copy selection when the selection is outside the message", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const range = document.createRange();
    range.selectNodeContents(screen.getByTestId("other"));
    select(range);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(labels()).not.toContain("Copy selection");
  });

  it("offers no edit, delete or report while whose message it is is not known", async () => {
    serve(ServerMemberRoleGql.MODERATOR);
    await renderMenu(ServerMemberRoleGql.MODERATOR, undefined);
    expect(labels()).toContain("Copy text");
    expect(labels().filter((label) => /^(Edit|Delete|Report)/u.test(label))).toEqual([]);
  });

  it("forwards from the main timeline with chat.forward_message on that message", async () => {
    const actions = listActions();
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Forward…" }));
    await waitFor(() => expect(actions.forward).toHaveBeenCalledWith("msg-1"));
    expect(onForward).not.toHaveBeenCalled();
  });

  it("opens the thread panel's forward dialog through onForward", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, undefined, "thread-9");
    fireEvent.click(screen.getByRole("menuitem", { name: "Forward…" }));
    expect(onForward).toHaveBeenCalledWith("msg-1", "hello");
  });

  it("copies the text with chat.copy_message_text in the main timeline", async () => {
    const actions = listActions();
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy text" }));
    await waitFor(() => expect(actions.textOf).toHaveBeenCalledWith("msg-1"));
  });

  it("opens the message's thread with chat.open_thread", async () => {
    listActions();
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: "Reply in thread" }));
    await waitFor(() => expect(useShellStore.getState().selectedRootMessageId).toBe("msg-1"));
  });

  it("edits the viewer's own message with chat.start_edit in the main timeline", async () => {
    const actions = listActions();
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit message" }));
    await waitFor(() => expect(actions.edit).toHaveBeenCalledWith("msg-1"));
  });

  it("opens from the keyboard with the ContextMenu key", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(menuIsOpen()).toBe(false);
    fireEvent.keyDown(screen.getByTestId("row"), { key: "ContextMenu" });
    expect(labels()[0]).toBe("Add reaction");
  });

  it("offers Reply before Reply in thread when onReply is given, and runs chat.start_reply", async () => {
    const actions = listActions();
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, undefined, undefined, vi.fn());
    expect(labels().slice(1, 4)).toEqual(["Copy text", "Reply", "Reply in thread"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Reply" }));
    await waitFor(() => expect(actions.reply).toHaveBeenCalledWith("msg-1"));
  });

  it("offers no Reply without onReply", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    expect(labels()).not.toContain("Reply");
  });

  it("drops Reply and Reply in thread in the thread panel, offers Edit there only with onEdit, and gives plugins the thread", async () => {
    pluginCommands.list = [{ id: "plugin.translate", title: "Translate" }];
    try {
      serve(ServerMemberRoleGql.MEMBER);
      await renderMenu(ServerMemberRoleGql.MEMBER, true, undefined, "thread-9", vi.fn());
      expect(labels()).toEqual([
        "Add reaction",
        "Copy text",
        "Forward…",
        "Pin message",
        "Delete message…",
        "Translate",
      ]);
      cleanup();
      await renderMenu(ServerMemberRoleGql.MEMBER, true, undefined, "thread-9", vi.fn(), vi.fn());
      expect(labels()).toEqual([
        "Add reaction",
        "Copy text",
        "Forward…",
        "Pin message",
        "Edit message",
        "Delete message…",
        "Translate",
      ]);
      fireEvent.click(screen.getByRole("menuitem", { name: "Translate" }));
      expect(dispatched).toHaveBeenCalledTimes(1);
      expect(dispatched.mock.calls[0][2]).toEqual({
        commandContext: expect.objectContaining({
          workspaceId: "ws-1",
          conversationId: "conv-1",
          selectedMessageId: "msg-1",
          threadId: "thread-9",
        }),
      });
    } finally {
      pluginCommands.list = [];
    }
  });

  it("Edit message in the thread panel calls onEdit and leaves the timeline's edit state alone", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    const onEdit = vi.fn();
    await renderMenu(ServerMemberRoleGql.MEMBER, true, undefined, "thread-9", undefined, onEdit);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit message" }));
    expect(onEdit).toHaveBeenCalledWith("msg-1");
    expect(useShellStore.getState().editingMessageId).toBeNull();
  });
});

describe("useMessageContextMenu — Mark unread from here", () => {
  const ITEM = "Mark unread from here";

  beforeEach(() => {
    requestMock.mockReset();
    useUnreadStore.setState({ countSources: { "ws-1": "markers" }, held: {} });
    useShellStore.setState({ selectedConversationId: "conv-1" });
  });

  it("marks from a top-level message on a host with read markers, and holds it", async () => {
    serve(ServerMemberRoleGql.MEMBER, { "mutation MarkAsUnread": () => ({ markAsUnread: true }) });
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    fireEvent.click(screen.getByRole("menuitem", { name: ITEM }));
    await waitFor(() =>
      expect(callsTo(requestMock, "mutation MarkAsUnread")).toEqual([
        { input: { workspaceId: "ws-1", conversationId: "conv-1", messageId: "msg-1" } },
      ]),
    );
    expect(useUnreadStore.getState().held).toEqual({ "conv-1": true });
  });

  it("is offered on the viewer's own message too", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, true);
    expect(labels()).toContain(ITEM);
  });

  it("is left out on a host without read markers", async () => {
    useUnreadStore.setState({ countSources: { "ws-1": "plain" } });
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    expect(labels()).not.toContain(ITEM);
  });

  it("is left out until the counts have shown what the host has", async () => {
    useUnreadStore.setState({ countSources: {} });
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false);
    expect(labels()).not.toContain(ITEM);
  });

  it("is left out in the thread panel", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, undefined, "thread-1");
    expect(labels()).not.toContain(ITEM);
  });

  it("is left out on a thread reply and on a deleted message", async () => {
    serve(ServerMemberRoleGql.MEMBER);
    await renderMenu(ServerMemberRoleGql.MEMBER, false, { threadId: "t-1" } as MessageItem);
    expect(labels()).not.toContain(ITEM);
    cleanup();
    await renderMenu(ServerMemberRoleGql.MEMBER, false, { isDeleted: true } as MessageItem);
    expect(labels()).not.toContain(ITEM);
  });
});

describe("useMessageContextMenu — ask an agent", () => {
  beforeEach(() => {
    requestMock.mockReset();
    platform.current = "desktop";
    serve(ServerMemberRoleGql.MEMBER);
  });

  afterEach(() => {
    platform.current = "web";
    resetAskAgent();
  });

  /** Opens the menu on a message of `conversation`, which both caches hold. */
  async function openOn(conversation: ConversationSummary, message?: MessageItem) {
    const qc = createTestQueryClient();
    for (const client of [qc, queryClient]) {
      client.setQueryData(queryKeys.conversations("ws-1"), { items: [conversation] });
      client.setQueryData(queryKeys.myServers(), [{ id: "ws-1", name: "Acme" }]);
    }
    render(
      <QueryClientProvider client={qc}>
        <MessageRow isOwnMessage={false} message={message} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(qc.getQueryData<{ viewerRole: string }>(queryKeys.server("ws-1"))?.viewerRole).toBe(
        ServerMemberRoleGql.MEMBER,
      ),
    );
    fireEvent.contextMenu(screen.getByTestId("row"));
  }

  it("asks about the message, through its command, in a channel", async () => {
    await openOn(makeConversation());
    expect(labels()).toContain("Ask agent…");
    fireEvent.click(screen.getByRole("menuitem", { name: "Ask agent…" }));
    await waitFor(() =>
      expect(useAskAgentStore.getState().choosing).toEqual({
        workspaceId: "ws-1",
        conversationId: "conv-1",
        messageId: "msg-1",
        channelName: "general",
        workspaceName: "Acme",
      }),
    );
  });

  it("is not offered in the web app", async () => {
    platform.current = "web";
    await openOn(makeConversation());
    expect(labels()).not.toContain("Ask agent…");
    expect(labels().some((l) => l.startsWith("Send to a cloud agent…"))).toBe(false);
  });

  it("sends the message to a cloud agent, right after Ask agent…, through its command", async () => {
    await openOn(makeConversation());
    const all = labels();
    const ask = all.indexOf("Ask agent…");
    expect(all[ask + 1]).toBe("Send to a cloud agent…Copilot or Claude Code works on a repo");
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: "Send to a cloud agent…: Copilot or Claude Code works on a repo",
      }),
    );
    await waitFor(() =>
      expect(useSendToCloudStore.getState().subject).toEqual({
        workspaceId: "ws-1",
        conversationId: "conv-1",
        messageId: "msg-1",
        channelName: "general",
        workspaceName: "Acme",
      }),
    );
    closeSendToCloud();
  });

  it.each([
    ["a direct message", { conversationType: ConversationTypeEnum.DIRECT, title: null }],
    ["a group", { conversationType: ConversationTypeEnum.GROUP, title: "crew" }],
    ["an encrypted channel", { encryptedAt: "2026-10-01T09:00:00Z" }],
  ])("is not offered in %s", async (_what, overrides) => {
    await openOn(makeConversation(overrides));
    expect(labels()).not.toContain("Ask agent…");
    expect(labels().some((l) => l.startsWith("Send to a cloud agent…"))).toBe(false);
  });
});
