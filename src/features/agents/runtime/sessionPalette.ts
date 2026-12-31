/** The palette's "Agent sessions" source: the sessions that run, found by title, agent or project. */

import { useMemo } from "react";

import type { PaletteMatch } from "../../commands/runtime/paletteSearch";
import type { CommandDefinition } from "../../commands/types";
import { useProjectsStore, type Project } from "../../projects/state/useProjectsStore";
import type { AgentSessionStatus } from "../acp/agentSession";
import { STATUS_LABELS, UNTITLED_SESSION } from "../components/sessions/sessionText";
import { useAgentSessionRows } from "../components/sessions/useAgentSessionRows";
import {
  useAgentSessionsStore,
  useRunningAgentSessionsStore,
  type RecentAgentSession,
} from "../state/useAgentSessionsStore";
import { showInvisibleCharacters } from "./invisibleCharacters";

export const AGENT_SESSIONS_CATEGORY = "Agent sessions";

/** A palette entry that opens a running agent session. */
export interface SessionPaletteItem extends CommandDefinition {
  agentSession: {
    key: string;
    status: AgentSessionStatus;
    /** The agent's name, and the project's after it when the session has one. */
    detail: string;
  };
}

export function isSessionPaletteItem(command: CommandDefinition): command is SessionPaletteItem {
  return "agentSession" in command;
}

/** The name of the project of each session in `keys` whose project is still here. */
function projectNames(
  keys: readonly string[],
  projectIds: Readonly<Record<string, string | null | undefined>>,
  recent: readonly RecentAgentSession[],
  projects: readonly Project[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const key of keys) {
    const id = projectIds[key] ?? recent.find((item) => item.key === key)?.projectId;
    const project = projects.find((item) => item.id === id);
    if (project) names.set(key, project.about.name);
  }
  return names;
}

/**
 * The running agent sessions of this device as palette entries, the ones waiting for the person
 * first; none off the desktop app.
 */
export function useSessionPaletteItems(): SessionPaletteItem[] {
  const { rows } = useAgentSessionRows({ allRunning: true });
  const projectIds = useRunningAgentSessionsStore((s) => s.projectIds);
  const recent = useAgentSessionsStore((s) => s.recent);
  const projects = useProjectsStore((s) => s.projects);

  return useMemo(() => {
    const running = rows.flatMap((row) =>
      row.status === null ? [] : [{ ...row, status: row.status }],
    );
    running.sort((a, b) => Number(b.status === "waiting") - Number(a.status === "waiting"));
    const names = projectNames(
      running.map((row) => row.key),
      projectIds,
      recent,
      projects,
    );
    return running.map((row): SessionPaletteItem => {
      const project = names.get(row.key);
      const detail = [row.agentName, ...(project === undefined ? [] : [project])]
        .map(showInvisibleCharacters)
        .join(" · ");
      return {
        id: `agent-session.${row.key}`,
        title: row.title ? showInvisibleCharacters(row.title) : UNTITLED_SESSION,
        description: `${detail} · ${STATUS_LABELS[row.status]}`,
        category: AGENT_SESSIONS_CATEGORY,
        sourceKind: "BUILT_IN",
        executionTarget: "DESKTOP_LOCAL",
        requiredContext: [],
        requiredCapabilities: [],
        visibleInPalette: true,
        visibleInContextMenus: false,
        keybindCapable: false,
        dangerous: false,
        agentSession: { key: row.key, status: row.status, detail },
      };
    });
  }, [rows, projectIds, recent, projects]);
}

/**
 * The list of an empty search with the sessions at its top.
 *
 * @param matches - Every entry of the palette, in its own order.
 * @param items - The session entries, in the order to show them.
 * @param limit - The most sessions listed.
 * @returns The first `limit` sessions, then the entries that are not sessions.
 */
export function sessionsFirst(
  matches: readonly PaletteMatch<CommandDefinition>[],
  items: readonly SessionPaletteItem[],
  limit: number,
): PaletteMatch<CommandDefinition>[] {
  return [
    ...items.slice(0, limit).map((item): PaletteMatch<CommandDefinition> => ({
      item,
      tier: 0,
      score: 0,
      titleRanges: null,
      descriptionRanges: null,
    })),
    ...matches.filter((match) => !isSessionPaletteItem(match.item)),
  ];
}
