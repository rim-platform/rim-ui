import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { toast } from "../../../../shared/toast";
import { Button } from "../../../../shared/ui/Button";
import { useOwnWindow } from "../../../../shared/ui/ownWindow";
import type { AgentSession, AgentSessionSnapshot, TranscriptItem } from "../../acp/agentSession";
import { backgroundTaskText, type BackgroundTask } from "../../acp/backgroundTasks";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { keepSessionPage } from "../../state/useAgentSessionsStore";
import { useSessionPageStore } from "../../state/useSessionPageStore";
import { useTranscriptFoldStore } from "../../state/useTranscriptFoldStore";
import { BACKGROUND_TITLE, formatRunningTime } from "./sessionText";
import { actionsFoldKey, groupTranscript } from "./transcriptGroups";

/**
 * What runs in the background of a session, each entry with how long it has run and Stop. Shows
 * nothing when nothing runs there or the person hid the list.
 */
export function BackgroundList({
  sessionKey,
  session,
  snapshot,
}: {
  sessionKey: string;
  session: AgentSession;
  snapshot: AgentSessionSnapshot;
}) {
  const hidden = useSessionPageStore((s) => s.pages[sessionKey]?.backgroundHidden === true);
  const { background, transcript } = snapshot;
  if (background.length === 0 || hidden) return null;
  return (
    <section
      aria-label={BACKGROUND_TITLE}
      className="space-y-1 rounded-lg border border-rim-line bg-rim-panel px-3 py-2"
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-xs font-medium text-rim-text">
          {`${BACKGROUND_TITLE} (${background.length})`}
        </h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => keepSessionPage(sessionKey, { backgroundHidden: true })}
        >
          Hide
        </Button>
      </div>
      <BackgroundRows
        sessionKey={sessionKey}
        session={session}
        tasks={background}
        transcript={transcript}
      />
    </section>
  );
}

/** The rows of the list, whose clock ticks once a second while they show. */
function BackgroundRows({
  sessionKey,
  session,
  tasks,
  transcript,
}: {
  sessionKey: string;
  session: AgentSession;
  tasks: readonly BackgroundTask[];
  transcript: readonly TranscriptItem[];
}) {
  const { win } = useOwnWindow();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = win.setInterval(() => setNow(Date.now()), 1000);
    return () => win.clearInterval(timer);
  }, [win]);
  return (
    <ul className="max-h-40 space-y-1 overflow-y-auto">
      {tasks.map((task) => (
        <BackgroundRow
          key={task.id}
          task={task}
          text={showInvisibleCharacters(backgroundTaskText(task, transcript))}
          time={formatRunningTime(now - task.startedAt)}
          onShow={
            hasCall(transcript, task.toolCallId)
              ? (doc) => showToolCall(doc, sessionKey, transcript, task.toolCallId)
              : null
          }
          onStop={() => {
            session.stopBackground(task.id).catch((error: unknown) => {
              toast.error(error instanceof Error ? error.message : String(error));
            });
          }}
        />
      ))}
    </ul>
  );
}

/**
 * One thing running in the background: what it is, for how long, and Stop when the agent can.
 *
 * @param onShow - Shows its tool call in the transcript of the document it is given, or `null`
 *   when the transcript has none.
 */
function BackgroundRow({
  task,
  text,
  time,
  onShow,
  onStop,
}: {
  task: BackgroundTask;
  text: string;
  time: string;
  onShow: ((doc: Document) => void) | null;
  onStop: () => void;
}) {
  const textClass = "min-w-0 flex-1 truncate text-left font-mono text-xs text-rim-text";
  return (
    <li className="flex items-center gap-2">
      {onShow ? (
        <button
          type="button"
          title={text}
          onClick={(event) => onShow(event.currentTarget.ownerDocument)}
          className={`${textClass} rounded hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent`}
        >
          {text}
        </button>
      ) : (
        <span title={text} className={textClass}>
          {text}
        </span>
      )}
      <span className="shrink-0 text-xs text-rim-text-muted">{time}</span>
      {task.canStop && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-background-stop
          aria-label={`Stop ${text}`}
          disabled={task.stopping}
          onClick={onStop}
        >
          Stop
        </Button>
      )}
    </li>
  );
}

/** Whether `item` is the tool call `toolCallId`. */
function isCall(item: TranscriptItem, toolCallId: string | null): boolean {
  return item.kind === "tool_call" && item.call.toolCallId === toolCallId;
}

/** Whether the transcript has the tool call `toolCallId`. */
function hasCall(transcript: readonly TranscriptItem[], toolCallId: string | null): boolean {
  return transcript.some((item) => isCall(item, toolCallId));
}

/**
 * Scrolls to a tool call's card in the session's page and gives it focus, first opening the folded
 * run of actions that holds it.
 *
 * @param doc - The document of the window the page is in.
 */
function showToolCall(
  doc: Document,
  sessionKey: string,
  transcript: readonly TranscriptItem[],
  toolCallId: string | null,
): void {
  const row = groupTranscript(transcript).find(
    (item) => item.kind === "actions" && item.items.some((entry) => isCall(entry, toolCallId)),
  );
  // The card is in the page only once its run is open.
  if (row?.kind === "actions") {
    flushSync(() => useTranscriptFoldStore.getState().unfold(actionsFoldKey(sessionKey, row.id)));
  }
  const card = Array.from(doc.querySelectorAll<HTMLElement>("[data-tool-call]")).find(
    (element) => element.dataset.toolCall === toolCallId,
  );
  card?.focus({ preventScroll: true });
  card?.scrollIntoView?.({ block: "center" });
}
