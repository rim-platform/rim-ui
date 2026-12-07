import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { ToolCall, ToolCallStatus } from "../../acp/acpClient";
import type { TranscriptItem } from "../../acp/agentSession";
import { useTranscriptFoldStore } from "../../state/useTranscriptFoldStore";
import { AgentTranscript } from "./AgentTranscript";

function tool(
  id: string,
  status: ToolCallStatus = "completed",
  kind: ToolCall["kind"] = "execute",
): TranscriptItem {
  return {
    kind: "tool_call",
    id,
    call: { toolCallId: id, title: `Step ${id}`, kind, status, content: [], locations: [] },
  };
}

describe("action groups", () => {
  beforeEach(() => useTranscriptFoldStore.setState({ open: {} }));

  it("shows only the summary until opened", () => {
    render(<AgentTranscript items={[tool("a"), tool("b")]} agentName="Agent" />);
    const button = screen.getByRole("button", { name: /2 actions\s*·\s*2 commands/ });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Step a")).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("list", { name: "Actions" })).toBeInTheDocument();
    expect(screen.getByText("Step a")).toBeInTheDocument();
    expect(screen.getByText("Step b")).toBeInTheDocument();
  });

  it("names the running action while the turn works", () => {
    render(
      <AgentTranscript
        items={[tool("a"), tool("b", "in_progress")]}
        agentName="Agent"
        turnStatus="working"
      />,
    );
    expect(screen.getByRole("button", { name: /Running Step b/ })).toBeInTheDocument();
  });

  it("says it waits for the answer", () => {
    render(
      <AgentTranscript
        items={[tool("a"), tool("b", "pending")]}
        agentName="Agent"
        turnStatus="waiting"
      />,
    );
    expect(screen.getByText(/Waiting for your answer/)).toHaveClass("text-rim-warm");
  });

  it("shows no live state on a group that is not last", () => {
    const items: TranscriptItem[] = [
      tool("a"),
      tool("b", "in_progress"),
      { kind: "agent_message", id: "m", messageId: null, content: [{ type: "text", text: "x" }] },
    ];
    render(<AgentTranscript items={items} agentName="Agent" turnStatus="working" />);
    expect(screen.queryByText(/Running/)).toBeNull();
  });

  it("shows failed actions in the danger colour", () => {
    render(<AgentTranscript items={[tool("a"), tool("b", "failed")]} agentName="Agent" />);
    expect(screen.getByText(/1 failed/)).toHaveClass("text-rim-danger");
  });

  it("keeps a group open when an item is appended", () => {
    const { rerender } = render(
      <AgentTranscript items={[tool("a"), tool("b")]} agentName="Agent" sessionKey="s1" />,
    );
    fireEvent.click(screen.getByRole("button", { name: /2 actions/ }));
    rerender(
      <AgentTranscript
        items={[tool("a"), tool("b"), tool("c")]}
        agentName="Agent"
        sessionKey="s1"
      />,
    );
    expect(screen.getByRole("button", { name: /3 actions/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("Step c")).toBeInTheDocument();
  });
});
