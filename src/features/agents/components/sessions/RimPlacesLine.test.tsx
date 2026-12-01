import { describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const WS = "01a232f3-e254-7007-9903-8cbfb36d414d";
const CH = "01a232f4-1631-7263-93a9-501ef0f87aad";

vi.mock("../../runtime/appAgentReads", () => ({
  workspaces: () => Promise.resolve([{ id: WS, name: "Demo​Team" }]),
  lookup: (workspaceId: string, channelId: string) =>
    Promise.resolve(
      workspaceId === WS && channelId === CH ? { id: CH, isChannel: true, encrypted: false } : null,
    ),
}));
vi.mock("../../runtime/appAgentChanges", () => ({
  channelName: () => Promise.resolve("backend"),
}));

import type { ToolCall } from "../../acp/acpClient";
import type { AgentSession, PendingPermission, TranscriptItem } from "../../acp/agentSession";
import { ABOUT_A_CHANNEL, ABOUT_A_MESSAGE } from "../../runtime/askContext";
import { AgentTranscript, ToolCallCard } from "./AgentTranscript";
import { ApprovalCard } from "./ApprovalCard";

function call(rawInput: ToolCall["rawInput"]): ToolCall {
  return {
    toolCallId: "c1",
    title: "rim: rim_read_messages",
    kind: "other",
    status: "pending",
    content: [],
    locations: [],
    rawInput,
  };
}

function approval(rawInput: ToolCall["rawInput"]) {
  const pending: PendingPermission = {
    requestId: "r1",
    toolCall: call(rawInput),
    options: [{ optionId: "allow", name: "Yes", kind: "allow_once" }],
  };
  const session = { answerPermission: vi.fn() } as unknown as AgentSession;
  render(<ApprovalCard session={session} agentName="Claude Code" pending={pending} />);
  return screen.getByRole("group", { name: "Claude Code wants to: rim: rim_read_messages" });
}

/** Lets the lookups answer and React render what they gave. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const BOTH = { workspaceId: WS, channelId: CH };
const BOTH_JSON = JSON.stringify(BOTH);

describe("the RIM places line", () => {
  it("names the channel and workspace on the approval card above the raw input", async () => {
    const card = approval(BOTH);
    const line = await within(card).findByText("In RIM: #backend in Demo⟦U+200B⟧Team");
    const raw = within(card).getByText(BOTH_JSON);
    expect(line.tagName).toBe("P");
    expect(line.compareDocumentPosition(raw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names the workspace alone when the channel does not resolve", async () => {
    const input = { workspaceId: WS, channelId: "01unknown" };
    const card = approval(input);
    expect(await within(card).findByText("In RIM: Demo⟦U+200B⟧Team")).toBeInTheDocument();
    expect(within(card).getByText(JSON.stringify(input))).toBeInTheDocument();
  });

  it("shows no line when nothing resolves", async () => {
    const input = { workspaceId: "01other", channelId: CH };
    const card = approval(input);
    expect(within(card).getByText(JSON.stringify(input))).toBeInTheDocument();
    await settle();
    expect(within(card).queryByText(/In RIM:/u)).toBeNull();
  });

  it("names the channel and workspace in the transcript's tool call card", async () => {
    const user = userEvent.setup();
    render(<ToolCallCard call={call(BOTH)} />);
    await user.click(screen.getByRole("button", { name: /rim_read_messages/u }));
    expect(await screen.findByText("In RIM: #backend in Demo⟦U+200B⟧Team")).toBeInTheDocument();
    expect(screen.getByText(BOTH_JSON)).toBeInTheDocument();
  });

  it("shows no line in the transcript for input without RIM ids", async () => {
    const user = userEvent.setup();
    render(<ToolCallCard call={call({ command: "npm test" })} />);
    await user.click(screen.getByRole("button", { name: /rim_read_messages/u }));
    expect(screen.getByText('{"command":"npm test"}')).toBeInTheDocument();
    await settle();
    expect(screen.queryByText(/In RIM:/u)).toBeNull();
  });
});

describe("the chip of a replayed prompt", () => {
  const MSG = "01a232f4-2222-7263-93a9-501ef0f87aad";

  function prompt(about: string, channelId: string, messageId: string | null = null) {
    const item: TranscriptItem = {
      kind: "user",
      id: "item-0",
      text: "Read the channel and summarise what was asked.",
      about,
      aboutReference: { workspaceId: WS, conversationId: channelId, messageId },
    };
    render(<AgentTranscript items={[item]} agentName="Claude Code" />);
  }

  it("names the channel as the live chip does once it resolves", async () => {
    prompt(ABOUT_A_CHANNEL, CH);
    expect(screen.getByText(ABOUT_A_CHANNEL)).toBeInTheDocument();
    expect(await screen.findByText("About: #backend")).toBeInTheDocument();
    expect(screen.queryByText(ABOUT_A_CHANNEL)).toBeNull();
  });

  it("names the channel of a message once it resolves", async () => {
    prompt(ABOUT_A_MESSAGE, CH, MSG);
    expect(screen.getByText(ABOUT_A_MESSAGE)).toBeInTheDocument();
    expect(await screen.findByText("About: a message in #backend")).toBeInTheDocument();
  });

  it("stays generic when the channel does not resolve", async () => {
    prompt(ABOUT_A_CHANNEL, "01unknown");
    await settle();
    expect(screen.getByText(ABOUT_A_CHANNEL)).toBeInTheDocument();
    expect(screen.queryByText(/#backend/u)).toBeNull();
  });

  it("leaves a chip that already names the channel as it is", async () => {
    prompt("About: #backend in Acme", CH);
    await settle();
    expect(screen.getByText("About: #backend in Acme")).toBeInTheDocument();
    expect(screen.queryByText("About: #backend")).toBeNull();
  });
});
