import { useId } from "react";

import { graphqlErrorMessage, isSchemaRefusal } from "../../../core/graphql/errors";
import { Button } from "../../../shared/ui/Button";
import { useBlockedPrincipals, useUnblockPrincipal } from "../api/useBlockedPrincipals";
import { blockedName } from "../blocking/blockedName";
import { useContactStore } from "../contacts/useContactStore";
import { useRelayStore } from "../state/useRelayStore";
import { formatDate } from "../../../shared/utils/formatTime";

/**
 * Settings → Direct messages → Blocked people: the people this account blocked, newest first,
 * each with when and an Unblock that lifts the block at once and says they can message you
 * again, and that a conversation they started comes back as a request when they next write in it. Nothing while the relay is off.
 */
export function BlockedPeople() {
  const headingId = useId();
  const relayOn = useRelayStore((s) => s.info !== null);
  const blocked = useBlockedPrincipals();
  const unblock = useUnblockPrincipal();
  const aliases = useContactStore((s) => s.aliases);

  if (!relayOn) return null;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3
        id={headingId}
        data-settings-anchor="direct-messages.blocked-people"
        className="text-sm font-semibold text-rim-text"
      >
        Blocked people
      </h3>
      {blocked.isPending && <p className="text-sm text-rim-text-muted">Loading…</p>}
      {blocked.isError && (
        <p role="alert" className="text-sm text-rim-danger">
          {isSchemaRefusal(blocked.error)
            ? "Your server does not list blocked people yet."
            : graphqlErrorMessage(blocked.error, "Could not load the people you blocked.")}
        </p>
      )}
      {blocked.data && blocked.data.length === 0 && (
        <p className="text-sm text-rim-text-muted">You haven't blocked anyone.</p>
      )}
      {blocked.data && blocked.data.length > 0 && (
        <ul className="divide-y divide-rim-line rounded-lg border border-rim-line bg-rim-panel">
          {blocked.data.map((entry) => {
            const name = blockedName(entry, aliases);
            const date = formatDate(entry.blockedAt);
            return (
              <li
                key={entry.principalId}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-rim-text">{name}</p>
                  <p className="text-xs text-rim-text-faint">Blocked {date}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Unblock ${name}`}
                  disabled={unblock.isPending}
                  isLoading={
                    unblock.isPending && unblock.variables?.principalId === entry.principalId
                  }
                  onClick={() => unblock.mutate({ principalId: entry.principalId, name })}
                >
                  Unblock
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
