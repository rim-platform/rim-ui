import { cn } from "../../../shared/ui/cn";
import type { WorkerStatus } from "../runtime/agentTeam";
import { DOT_CLASSES } from "./memberStatus";

/** A member's status as a dot. */
export function StatusDot({ status }: { status: WorkerStatus }) {
  return <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASSES[status])} />;
}

/** A member's status as a word, warm while it waits for the person. */
export function StatusWord({ text, status }: { text: string; status: WorkerStatus }) {
  return (
    <span
      className={cn(
        "shrink-0 text-xs",
        status === "waiting_for_person" ? "text-rim-warm" : "text-rim-text-muted",
      )}
    >
      {text}
    </span>
  );
}
