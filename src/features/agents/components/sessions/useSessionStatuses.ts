import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { AgentSession, AgentSessionStatus } from "../../acp/agentSession";
import { contextShare } from "./ContextUsage";

/**
 * Every session's status, kept current: re-renders whenever one changes.
 *
 * @returns Each key's status.
 */
export function useStatuses(
  sessions: Record<string, AgentSession>,
): Record<string, AgentSessionStatus> {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = Object.values(sessions).map((session) => session.subscribe(listener));
      return () => stops.forEach((stop) => stop());
    },
    [sessions],
  );
  const read = useCallback(
    () =>
      Object.entries(sessions)
        .map(([key, session]) => `${key}=${session.status}`)
        .join("\n"),
    [sessions],
  );
  const joined = useSyncExternalStore(subscribe, read);
  return useMemo(() => {
    const statuses: Record<string, AgentSessionStatus> = {};
    for (const line of joined === "" ? [] : joined.split("\n")) {
      const at = line.indexOf("=");
      statuses[line.slice(0, at)] = line.slice(at + 1) as AgentSessionStatus;
    }
    return statuses;
  }, [joined]);
}

/**
 * Every session's share of its context window in use, kept current: re-renders whenever one
 * changes.
 *
 * @returns Each key's share from 0 to 1, `null` when the window has no size; a key is absent
 *   until its agent reports its use.
 */
export function useContextShares(
  sessions: Record<string, AgentSession>,
): Record<string, number | null> {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = Object.values(sessions).map((session) => session.subscribe(listener));
      return () => stops.forEach((stop) => stop());
    },
    [sessions],
  );
  const read = useCallback(
    () =>
      Object.entries(sessions)
        .flatMap(([key, session]) => {
          const { usage } = session.getSnapshot();
          if (!usage) return [];
          const share = contextShare(usage.used, usage.size);
          return [`${key}=${share === null ? "" : share}`];
        })
        .join("\n"),
    [sessions],
  );
  const joined = useSyncExternalStore(subscribe, read);
  return useMemo(() => {
    const shares: Record<string, number | null> = {};
    for (const line of joined === "" ? [] : joined.split("\n")) {
      const at = line.lastIndexOf("=");
      const value = line.slice(at + 1);
      shares[line.slice(0, at)] = value === "" ? null : Number(value);
    }
    return shares;
  }, [joined]);
}
