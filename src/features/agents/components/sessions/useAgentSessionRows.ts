import { useMemo } from "react";

import { agentAvailable } from "../../../agent/agentAvailability";
import type { AgentSessionStatus } from "../../acp/agentSession";
import { listedSessionKeys } from "../../runtime/listedSessions";
import {
  shownTitle,
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
} from "../../state/useAgentSessionsStore";
import { useContextShares, useLiveTitles, useStatuses } from "./useSessionStatuses";

/** The most sessions a short list shows. */
export const AGENT_SESSION_ROWS = 6;

/** One agent session as a short list shows it. */
export interface AgentSessionRow {
  key: string;
  agentName: string;
  /** The session's title, or `null` before it has one. */
  title: string | null;
  /** Its status while its program runs, or `null` for a recent one that is not running. */
  status: AgentSessionStatus | null;
  /** The share of its context window in use, 0 to 1, or `null` when not known. */
  contextShare: number | null;
  /** When it last started or ended a turn, waited, or ended, ISO 8601, when known. */
  lastActivityAt: string | null;
  /** Whether it finished a turn or started waiting since the person last had its page open. */
  unseen: boolean;
  /** The id of the project's team its recent entry says it leads, or `null`. */
  leadOf: string | null;
}

/** A short list of agent sessions, and how many wait for the person. */
export interface AgentSessionRows {
  rows: readonly AgentSessionRow[];
  /** How many sessions wait for the person's answer, the ones past the limit too. */
  waiting: number;
  /** How many sessions are working on a turn, the ones past the limit too. */
  working: number;
}

/**
 * The agent sessions of this device, the running ones first, then the recent ones, the latest
 * activity first in each; none off the desktop app.
 *
 * @param options.limit - The most rows.
 * @param options.allRunning - Lists every running session, then recent ones until there are
 *   `limit` rows in all.
 * @param options.projectId - When given, only the sessions of that project.
 */
export function useAgentSessionRows(
  options: { limit?: number; projectId?: string; allRunning?: boolean } = {},
): AgentSessionRows {
  const { limit = AGENT_SESSION_ROWS, projectId, allRunning = false } = options;
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const unseen = useRunningAgentSessionsStore((s) => s.unseen);
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const recent = useAgentSessionsStore((s) => s.recent);
  const statuses = useStatuses(sessions);
  const shares = useContextShares(sessions);
  const unnamed = useMemo(
    () => Object.keys(sessions).filter((key) => !recent.some((item) => item.key === key)),
    [sessions, recent],
  );
  const liveTitles = useLiveTitles(sessions, unnamed);
  const available = agentAvailable();

  return useMemo(() => {
    if (!available) return { rows: [], waiting: 0, working: 0 };
    const inProject = (key: string): boolean =>
      projectId === undefined ||
      (projectIds[key] ?? recent.find((item) => item.key === key)?.projectId ?? null) === projectId;
    const listed = listedSessionKeys(
      Object.keys(sessions).filter(inProject),
      (key) => statuses[key],
      recent,
    );
    const { running } = listed;
    const rows: AgentSessionRow[] = running.map((key) => {
      const entry = recent.find((item) => item.key === key);
      return {
        key,
        agentName: sessions[key].getSnapshot().name,
        title: entry ? shownTitle(entry) : (liveTitles[key] ?? null),
        status: statuses[key],
        contextShare: shares[key] ?? null,
        lastActivityAt: entry?.lastActivityAt ?? null,
        unseen: unseen[key] === true,
        leadOf: entry?.team?.role === "lead" ? entry.team.teamId : null,
      };
    });
    const recentKeys = new Set(listed.recent);
    for (const entry of recent) {
      if (!recentKeys.has(entry.key) || !inProject(entry.key)) continue;
      rows.push({
        key: entry.key,
        agentName: entry.agentName,
        title: shownTitle(entry),
        status: null,
        contextShare: null,
        lastActivityAt: entry.lastActivityAt,
        unseen: unseen[entry.key] === true,
        leadOf: entry.team?.role === "lead" ? entry.team.teamId : null,
      });
    }
    const waiting = running.filter((key) => statuses[key] === "waiting").length;
    const working = running.filter((key) => statuses[key] === "working").length;
    const shown = allRunning ? Math.max(limit, running.length) : limit;
    return { rows: rows.slice(0, shown), waiting, working };
  }, [
    available,
    sessions,
    statuses,
    shares,
    liveTitles,
    recent,
    unseen,
    projectIds,
    limit,
    projectId,
    allRunning,
  ]);
}
