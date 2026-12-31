import type { QueuedPrompt } from "../../acp/agentSession";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";
import { Button } from "../../../../shared/ui/Button";

/** Why a queued message can't be edited while the text box holds something. */
const EMPTY_THE_BOX_FIRST = "Empty the text box first.";

/**
 * The messages waiting for the agent's turn to end, each with Edit and Remove; while a turn
 * runs, an entry the agent can take now also has Send now, and while none runs a Send button
 * sends them all as one prompt. Shows nothing when none is queued.
 *
 * @param turnRunning - Whether the agent is working or waiting for an answer.
 * @param canEdit - Whether the text box is empty and has no chip, so an entry can go back in it.
 * @param canSendNow - Whether an entry can be sent into the running turn.
 */
export function QueuedList({
  entries,
  agentName,
  turnRunning,
  canEdit,
  onEdit,
  onRemove,
  onSend,
  canSendNow,
  onSendNow,
}: {
  entries: readonly QueuedPrompt[];
  agentName: string;
  turnRunning: boolean;
  canEdit: boolean;
  onEdit: (entry: QueuedPrompt) => void;
  onRemove: (entry: QueuedPrompt) => void;
  onSend: () => void;
  canSendNow: (entry: QueuedPrompt) => boolean;
  onSendNow: (entry: QueuedPrompt) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <section
      aria-label="Queued messages"
      className="space-y-1 rounded-lg border border-rim-line bg-rim-panel px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-xs font-medium text-rim-text">
          {entries.length > 1 ? `Queued (${entries.length})` : "Queued"}
        </h2>
        <p className="min-w-0 flex-1 text-xs text-rim-text-muted">
          {turnRunning ? `Sent when ${agentName} finishes.` : "Not sent yet."}
        </p>
        {!turnRunning && (
          <Button type="button" size="sm" onClick={onSend}>
            Send
          </Button>
        )}
      </div>
      <ul className="space-y-1">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              {entry.context && (
                <span className="inline-flex max-w-full rounded-full border border-rim-accent/30 bg-rim-panel-soft px-2 py-0.5 text-xs text-rim-text">
                  <span className="truncate">{showInvisibleCharacters(entry.context.label)}</span>
                </span>
              )}
              <p
                className="line-clamp-2 whitespace-pre-wrap break-words text-sm text-rim-text"
                title={showInvisibleCharacters(entry.text)}
              >
                {showInvisibleCharacters(entry.text)}
              </p>
            </div>
            {turnRunning && canSendNow(entry) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Send queued message now"
                onClick={() => onSendNow(entry)}
              >
                Send now
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Edit queued message"
              disabled={!canEdit}
              title={canEdit ? undefined : EMPTY_THE_BOX_FIRST}
              onClick={() => onEdit(entry)}
            >
              Edit
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Remove queued message"
              onClick={() => onRemove(entry)}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
