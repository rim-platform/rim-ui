import { describe, expect, it } from "vitest";

import type { ToolCall, ToolCallStatus, ToolKind } from "../../acp/acpClient";
import type { TranscriptItem } from "../../acp/agentSession";
import {
  actionCount,
  failedCount,
  groupTranscript,
  kindsSummary,
  liveActivity,
} from "./transcriptGroups";

function makeCall(
  id: string,
  kind: ToolKind = "other",
  status: ToolCallStatus = "completed",
): ToolCall {
  return { toolCallId: id, title: `call ${id}`, kind, status, content: [], locations: [] };
}
const tool = (id: string, kind: ToolKind = "other"): TranscriptItem => ({
  kind: "tool_call",
  id,
  call: makeCall(id, kind),
});
const thought = (id: string): TranscriptItem => ({
  kind: "thought",
  id,
  messageId: null,
  content: [{ type: "text", text: "hm" }],
});
const message = (id: string): TranscriptItem => ({
  kind: "agent_message",
  id,
  messageId: null,
  content: [{ type: "text", text: "hi" }],
});
const user = (id: string): TranscriptItem => ({ kind: "user", id, text: "go" });
const plan = (id: string): TranscriptItem => ({ kind: "plan", id, entries: [] });
const notice = (id: string): TranscriptItem => ({
  kind: "notice",
  id,
  tone: "info",
  text: "note",
});

describe("groupTranscript", () => {
  it("folds two tool calls into one row with the thoughts inside", () => {
    const rows = groupTranscript([tool("a"), thought("t"), tool("b")]);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row.kind !== "actions") throw new Error("expected actions");
    expect(row.id).toBe("a");
    expect(row.items.map((item) => item.id)).toEqual(["a", "t", "b"]);
    expect(row.calls.map((call) => call.toolCallId)).toEqual(["a", "b"]);
  });

  it("keeps a message posted in RIM out of the folded actions", () => {
    const post: TranscriptItem = {
      kind: "rim_post",
      id: "p",
      workspaceId: "w1",
      channelId: "c1",
      messageId: "m1",
    };
    const rows = groupTranscript([tool("a"), tool("b"), post, tool("c"), tool("d")]);
    expect(rows.map((row) => row.kind)).toEqual(["actions", "item", "actions"]);
    expect(rows[1]).toEqual({ kind: "item", item: post });
  });

  it("leaves a single call and a lone thought as items", () => {
    expect(groupTranscript([tool("a")]).map((row) => row.kind)).toEqual(["item"]);
    expect(groupTranscript([thought("t")]).map((row) => row.kind)).toEqual(["item"]);
    expect(groupTranscript([thought("t"), tool("a"), message("m")]).map((r) => r.kind)).toEqual([
      "item",
      "item",
      "item",
    ]);
  });

  it.each([
    ["agent message", message("x")],
    ["user", user("x")],
    ["plan", plan("x")],
    ["notice", notice("x")],
  ])("ends a run at a %s", (_name, breaker) => {
    const rows = groupTranscript([tool("a"), tool("b"), breaker, tool("c"), tool("d")]);
    expect(rows.map((row) => row.kind)).toEqual(["actions", "item", "actions"]);
  });

  it("keeps the first item's id as the run grows", () => {
    const first = groupTranscript([tool("a"), tool("b")])[0];
    const grown = groupTranscript([tool("a"), tool("b"), tool("c")])[0];
    expect(first.kind === "actions" && first.id).toBe("a");
    expect(grown.kind === "actions" && grown.id).toBe("a");
  });
});

describe("summary", () => {
  const calls = (kinds: ToolKind[]) => kinds.map((kind, index) => makeCall(`c${index}`, kind));

  it("counts the actions", () => {
    expect(actionCount(calls(["read", "read"]))).toBe("2 actions");
  });

  it("lists the three largest kinds", () => {
    const list = calls([
      ...Array<ToolKind>(8).fill("execute"),
      ...Array<ToolKind>(4).fill("read"),
      "edit",
      "edit",
      "fetch",
    ]);
    expect(kindsSummary(list)).toBe("8 commands, 4 reads, 2 edits");
  });

  it("breaks ties in the kinds' order and uses singular nouns", () => {
    expect(kindsSummary(calls(["search", "read", "edit"]))).toBe("1 read, 1 edit, 1 search");
    expect(kindsSummary(calls(["other", "think", "think"]))).toBe(
      "2 thought steps, 1 other action",
    );
    expect(kindsSummary(calls(["switch_mode", "delete", "move", "fetch", "fetch"]))).toBe(
      "2 fetches, 1 deletion, 1 move",
    );
  });

  it("counts failed calls", () => {
    expect(failedCount([makeCall("a"), makeCall("b", "read", "failed")])).toBe(1);
  });

  it("leaves calls in the background, or stopped there, out of the failed and the live ones", () => {
    const running: ToolCall = { ...makeCall("a", "execute", "in_progress"), background: "running" };
    const stopped: ToolCall = { ...makeCall("b", "execute", "failed"), background: "stopped" };
    expect(failedCount([running, stopped, makeCall("c", "read", "failed")])).toBe(1);
    expect(liveActivity([running, stopped], "working")).toEqual({ kind: "running", title: null });
    expect(
      liveActivity([makeCall("c", "read", "in_progress"), running, stopped], "working"),
    ).toEqual({ kind: "running", title: "call c" });
  });

  it("names the live activity", () => {
    const list = [
      makeCall("a", "read", "completed"),
      makeCall("b", "read", "in_progress"),
      makeCall("c", "read", "pending"),
    ];
    expect(liveActivity(list, "waiting")).toEqual({ kind: "waiting" });
    expect(liveActivity(list, "working")).toEqual({ kind: "running", title: "call b" });
    expect(liveActivity(list.slice(2), "working")).toEqual({ kind: "running", title: "call c" });
    expect(liveActivity(list.slice(0, 1), "working")).toEqual({ kind: "running", title: null });
    expect(liveActivity(list, "ready")).toBeNull();
    expect(liveActivity(list, undefined)).toBeNull();
  });
});
