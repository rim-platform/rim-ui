import type { ToolCall, ToolCallStatus, ToolKind } from "../../acp/acpClient";
import type { AgentSessionStatus, TranscriptItem } from "../../acp/agentSession";

/** A row of the transcript: one item, or a folded run of the agent's actions. */
export type TranscriptRow =
  | { kind: "item"; item: TranscriptItem }
  | { kind: "actions"; id: string; items: TranscriptItem[]; calls: ToolCall[] };

/**
 * Folds each run of consecutive tool calls and thoughts that holds two or more tool calls into
 * one `actions` row; every other item is its own `item` row. A row's id is its first item's id.
 */
export function groupTranscript(items: readonly TranscriptItem[]): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  let run: TranscriptItem[] = [];
  const flush = () => {
    const calls: ToolCall[] = [];
    for (const item of run) if (item.kind === "tool_call") calls.push(item.call);
    if (calls.length >= 2) rows.push({ kind: "actions", id: run[0].id, items: run, calls });
    else for (const item of run) rows.push({ kind: "item", item });
    run = [];
  };
  for (const item of items) {
    if (item.kind === "tool_call" || item.kind === "thought") run.push(item);
    else {
      flush();
      rows.push({ kind: "item", item });
    }
  }
  flush();
  return rows;
}

/** The name the fold store keeps the open state of a session's `actions` row under. */
export function actionsFoldKey(sessionKey: string, rowId: string): string {
  return `${sessionKey}:${rowId}`;
}

const KIND_NOUNS: Record<ToolKind, [string, string]> = {
  execute: ["command", "commands"],
  read: ["read", "reads"],
  edit: ["edit", "edits"],
  search: ["search", "searches"],
  fetch: ["fetch", "fetches"],
  delete: ["deletion", "deletions"],
  move: ["move", "moves"],
  think: ["thought step", "thought steps"],
  switch_mode: ["mode switch", "mode switches"],
  other: ["other action", "other actions"],
};

const KIND_ORDER = Object.keys(KIND_NOUNS) as ToolKind[];

/** The number of actions in a group, such as "14 actions". */
export function actionCount(calls: readonly ToolCall[]): string {
  return `${calls.length} ${calls.length === 1 ? "action" : "actions"}`;
}

/** The three largest kinds of a group's calls, such as "8 commands, 4 reads, 2 edits". */
export function kindsSummary(calls: readonly ToolCall[]): string {
  const counts = new Map<ToolKind, number>();
  for (const call of calls) counts.set(call.kind, (counts.get(call.kind) ?? 0) + 1);
  return KIND_ORDER.filter((kind) => counts.has(kind))
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
    .slice(0, 3)
    .map((kind) => {
      const count = counts.get(kind) ?? 0;
      return `${count} ${KIND_NOUNS[kind][count === 1 ? 0 : 1]}`;
    })
    .join(", ");
}

/** How many of a group's calls failed, without the ones in the background or stopped there. */
export function failedCount(calls: readonly ToolCall[]): number {
  return calls.filter((call) => call.status === "failed" && call.background === undefined).length;
}

/** What a live group is doing now. */
export type LiveActivity = { kind: "waiting" } | { kind: "running"; title: string | null } | null;

/**
 * What the last group of a running turn shows: a wait for the person's answer, or the call
 * running now (the last `in_progress`, else the last `pending`), without the ones in the
 * background; `null` when the turn is not running.
 */
export function liveActivity(
  calls: readonly ToolCall[],
  turnStatus: AgentSessionStatus | undefined,
): LiveActivity {
  if (turnStatus === "waiting") return { kind: "waiting" };
  if (turnStatus !== "working") return null;
  const current = lastWith(calls, "in_progress") ?? lastWith(calls, "pending");
  return { kind: "running", title: current ? current.title.trim() || "Tool call" : null };
}

function lastWith(calls: readonly ToolCall[], status: ToolCallStatus): ToolCall | undefined {
  for (let index = calls.length - 1; index >= 0; index--) {
    const call = calls[index];
    if (call.status === status && call.background === undefined) return call;
  }
  return undefined;
}
