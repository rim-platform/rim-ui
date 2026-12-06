import { HoverTooltip } from "../../../../shared/ui/HoverTooltip";
import { cn } from "../../../../shared/ui/cn";
import type { SessionCost } from "../../acp/acpClient";
import type { AgentSessionSnapshot } from "../../acp/agentSession";
import { useAgentSessionDisplayStore } from "../../state/useAgentSessionDisplayStore";

const WARM_FROM = 0.8;
const DANGER_FROM = 0.95;

/** @returns The share of the window in use from 0 to 1, or `null` when the window has no size. */
export function contextShare(used: number, size: number): number | null {
  if (size <= 0) return null;
  return Math.min(1, Math.max(0, used / size));
}

/** @returns `share` as a whole percent, `<1%` when it is above 0 but under a percent. */
export function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** @returns A token count in compact form, such as `53K`. */
export function formatTokens(tokens: number): string {
  return COMPACT.format(tokens);
}

/** @returns A cost as money for an ISO 4217 code, else as `12.3 credits`. */
export function formatCost(cost: SessionCost): string {
  if (/^[A-Z]{3}$/.test(cost.currency)) {
    try {
      return new Intl.NumberFormat("en", {
        style: "currency",
        currency: cost.currency,
        maximumFractionDigits: 2,
      }).format(cost.amount);
    } catch {
      // Not a currency code Intl knows: fall through to the plain form.
    }
  }
  return `${Math.round(cost.amount * 100) / 100} ${cost.currency}`;
}

/** @returns The bar's fill colour class for `share`. */
function fillClass(share: number): string {
  if (share >= DANGER_FROM) return "bg-rim-danger";
  if (share >= WARM_FROM) return "bg-rim-warm";
  return "bg-rim-accent";
}

/**
 * How much of the agent's context window is in use, in the session bar: a meter and a percentage
 * with the tokens (and, when the person asked for it, the cost) on hover. Once a turn ended
 * without any report it says the agent does not report it; before that, nothing.
 */
export function ContextUsage({
  snapshot,
  agentName,
}: {
  snapshot: AgentSessionSnapshot;
  agentName: string;
}) {
  const showCost = useAgentSessionDisplayStore((s) => s.showCost);
  const { usage, usageReported } = snapshot;

  if (usage === null) {
    if (usageReported !== "no") return null;
    return (
      <HoverTooltip
        content={
          <span className="text-xs text-rim-text">
            {agentName} doesn&apos;t report how much of its context it has used.
          </span>
        }
      >
        <span tabIndex={0} className="text-xs text-rim-text-faint">
          Context not reported
        </span>
      </HoverTooltip>
    );
  }

  const share = contextShare(usage.used, usage.size);
  const tokens =
    usage.size > 0
      ? `${formatTokens(usage.used)} of ${formatTokens(usage.size)} tokens`
      : `${formatTokens(usage.used)} tokens`;
  const percent = share === null ? 0 : Math.round(share * 100);
  return (
    <HoverTooltip
      content={
        <div className="text-xs text-rim-text">
          <div>{tokens}</div>
          {showCost && usage.cost !== null && (
            <div className="text-rim-text-muted">
              {formatCost(usage.cost)} so far, as the agent reports it
            </div>
          )}
        </div>
      }
    >
      <span tabIndex={0} className="flex shrink-0 items-center gap-2">
        {share !== null && (
          <span
            role="meter"
            aria-label="Context used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={tokens}
            className="h-1.5 w-16 overflow-hidden rounded-full bg-rim-line"
          >
            <span
              className={cn("block h-full rounded-full", fillClass(share))}
              style={{ width: `${share * 100}%` }}
            />
          </span>
        )}
        <span className="text-xs text-rim-text-muted">
          {share === null ? tokens : `${formatShare(share)} context`}
        </span>
      </span>
    </HoverTooltip>
  );
}
