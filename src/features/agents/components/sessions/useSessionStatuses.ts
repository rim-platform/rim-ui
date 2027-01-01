import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { AgentSession, AgentSessionStatus } from "../../acp/agentSession";
import { backgroundCount } from "../../acp/backgroundTasks";
import {
  isLiveStatus,
  liveSessionTitle,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { contextShare } from "./contextUse";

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
 * How many run in the background of a session, in words, kept current; `null` when nothing does or
 * the session isn't in memory.
 */
export function useBackgroundCount(key: string): string | null {
  const session = useRunningAgentSessionsStore((s) => s.sessions[key]);
  const subscribe = useCallback(
    (listener: () => void) => (session ? session.subscribe(listener) : () => {}),
    [session],
  );
  const read = useCallback(() => {
    const background = session?.getSnapshot().background ?? [];
    return background.length === 0 ? null : backgroundCount(background);
  }, [session]);
  return useSyncExternalStore(subscribe, read);
}

/** How many agents run in the project, or 0 without one; re-renders whenever that changes. */
export function useRunningInProject(projectId: string | null): number {
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const statuses = useStatuses(useRunningAgentSessionsStore((s) => s.sessions));
  return Object.entries(statuses).filter(
    ([key, status]) => projectId !== null && projectIds[key] === projectId && isLiveStatus(status),
  ).length;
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

/**
 * The titles of the given sessions in memory that have no recent entry, kept current: re-renders
 * whenever one changes.
 *
 * @param sessions - The sessions in memory.
 * @param keys - The keys to read titles for.
 * @returns Each key's title; a key with none is absent.
 */
export function useLiveTitles(
  sessions: Record<string, AgentSession>,
  keys: readonly string[],
): Record<string, string> {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = keys.flatMap((key) =>
        sessions[key] ? [sessions[key].subscribe(listener)] : [],
      );
      return () => stops.forEach((stop) => stop());
    },
    [sessions, keys],
  );
  const read = useCallback(
    () =>
      JSON.stringify(
        keys.flatMap((key) => {
          const title = liveSessionTitle(key);
          return title === null ? [] : [[key, title]];
        }),
      ),
    [keys],
  );
  const joined = useSyncExternalStore(subscribe, read);
  return useMemo(() => Object.fromEntries(JSON.parse(joined) as [string, string][]), [joined]);
}

/**
 * The names of the servers of the agent's own settings pointing at RIM that the live sessions of
 * a project turned off, kept current.
 *
 * @param projectId - The project.
 * @returns The names, each once, in the order the sessions found them; empty when there are none.
 */
export function useOwnRimConnectionsOff(projectId: string): string[] {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = Object.values(sessions).map((session) => session.subscribe(listener));
      return () => stops.forEach((stop) => stop());
    },
    [sessions],
  );
  const read = useCallback(() => {
    const names = new Set<string>();
    for (const [key, session] of Object.entries(sessions)) {
      if (projectIds[key] !== projectId || !isLiveStatus(session.status)) continue;
      for (const name of session.getSnapshot().ownRimConnectionsOff ?? []) names.add(name);
    }
    return JSON.stringify([...names]);
  }, [sessions, projectIds, projectId]);
  const joined = useSyncExternalStore(subscribe, read);
  return useMemo(() => JSON.parse(joined) as string[], [joined]);
}
