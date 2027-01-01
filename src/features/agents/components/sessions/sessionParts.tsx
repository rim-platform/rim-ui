import { ExternalLink } from "lucide-react";

import { cn } from "../../../../shared/ui/cn";
import type { AgentSessionStatus } from "../../acp/agentSession";
import { BACKGROUND_TITLE, STATUS_LABELS } from "./sessionText";
import { useBackgroundCount } from "./useSessionStatuses";

const STATUS_CLASSES: Record<AgentSessionStatus, string> = {
  starting: "border-rim-line text-rim-text-muted",
  ready: "border-rim-success/30 text-rim-success",
  working: "border-rim-accent/30 text-rim-accent",
  waiting: "border-rim-warm/30 text-rim-warm",
  ended: "border-rim-line text-rim-text-faint",
  failed: "border-rim-danger/30 text-rim-danger",
};

/** A session's status as a small chip. */
export function SessionStatusChip({ status }: { status: AgentSessionStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-xs",
        STATUS_CLASSES[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

/** How many run in the background of a session, beside its status in a list; nothing for none. */
export function BackgroundCount({ sessionKey }: { sessionKey: string }) {
  const count = useBackgroundCount(sessionKey);
  return (
    count !== null && (
      <span title={BACKGROUND_TITLE} className="shrink-0 text-xs text-rim-text-faint">
        {count}
      </span>
    )
  );
}

/** Marks a session in a list whose page is in a window of its own. */
export function InOwnWindowIcon() {
  return (
    <ExternalLink
      role="img"
      aria-label="In its own window"
      className="h-3.5 w-3.5 shrink-0 text-rim-text-muted"
    />
  );
}
