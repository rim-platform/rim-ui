import { memo } from "react";
import { Sparkles } from "lucide-react";

import { HoverTooltip } from "../../../../shared/ui/HoverTooltip";
import { cn } from "../../../../shared/ui/cn";

/**
 * The small mark beside a message an agent posted for its author; hovering or focusing it says
 * whose agent posted it.
 *
 * @param name - The author's shown name, the person whose agent it is.
 * @param className - Extra classes for the mark's placement in its row.
 */
export const AgentMark = memo(function AgentMark({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const label = `Sent by ${name}'s agent.`;
  return (
    <HoverTooltip
      content={<span className="text-xs text-rim-text whitespace-nowrap">{label}</span>}
    >
      <span
        tabIndex={0}
        role="img"
        aria-label={label}
        className={cn("inline-flex self-center text-rim-text-faint", className)}
      >
        <Sparkles className="h-3 w-3" aria-hidden />
      </span>
    </HoverTooltip>
  );
});
