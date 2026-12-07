import { HoverTooltip } from "../../../../shared/ui/HoverTooltip";
import { cn } from "../../../../shared/ui/cn";
import type { AgentSessionSnapshot } from "../../acp/agentSession";
import { useAgentSessionDisplayStore } from "../../state/useAgentSessionDisplayStore";
import {
  limitColorClass,
  limitLabel,
  limitLine,
  limitsAriaLabel,
  shownLimits,
} from "./planLimitsText";

/**
 * The agent's plan limits in the session bar: the 5-hour and weekly use as short text, with the
 * reset times on hover. Nothing when the agent reported none or the person turned it off.
 */
export function PlanLimits({
  snapshot,
  agentName,
}: {
  snapshot: AgentSessionSnapshot;
  agentName: string;
}) {
  const show = useAgentSessionDisplayStore((s) => s.showPlanLimits);
  const shown = shownLimits(snapshot.planLimits);
  if (!show || shown.length === 0) return null;

  return (
    <HoverTooltip
      content={
        <div className="text-xs text-rim-text">
          {shown.map(([window, limit]) => (
            <div key={window}>{limitLine(window, limit)}</div>
          ))}
          <div className="text-rim-text-muted">
            Limits of your {agentName} plan, shared by all your sessions.
          </div>
        </div>
      }
    >
      <span
        tabIndex={0}
        role="group"
        aria-label={limitsAriaLabel(shown)}
        className="flex shrink-0 items-center gap-2"
      >
        {shown.map(([window, limit]) => (
          <span key={window} className={cn("text-xs", limitColorClass(limit))}>
            {limitLabel(window, limit)}
          </span>
        ))}
      </span>
    </HoverTooltip>
  );
}
