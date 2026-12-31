import { useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { useShellStore } from "../../../shell/state/useShellStore";
import { Button } from "../../../shared/ui/Button";
import { useContextMenu } from "../../../shared/ui/contextMenu/useContextMenu";
import { DropdownMenu, type DropdownMenuItem } from "../../../shared/ui/DropdownMenu";
import { formatRelativeTime } from "../../../shared/utils/formatTime";
import type { AgentRow as AgentRowData } from "../runtime/agentRows";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import type { AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { AgentDetail, grantSummary, type ChannelName } from "./AgentDetail";

/** What a row's buttons and menu ask of the page. */
export interface AgentRowActions {
  chooseReads: (agent: ConnectedAgent) => void;
  /** Opens the dialog that chooses where the agent posts without asking. */
  choosePosting: (agent: ConnectedAgent) => void;
  openRecord: (agent: ConnectedAgent) => void;
  openRuns: (agent: ConnectedAgent) => void;
  signIn: (profile: AgentProgramProfile) => void;
  editProgram: (profile: AgentProgramProfile) => void;
  /** Asks before removing the row's program, or disconnecting its agent when it has none. */
  remove: (row: AgentRowData) => void;
  /** Disconnects the identity a program reads with in one project. */
  disconnectInProject: (agentId: string, name: string, projectName: string) => void;
  /** Opens adding an agent again for one whose setup was not finished, with a new token. */
  finishSetup: (agent: ConnectedAgent) => void;
  /** Opens the start window with the row's program chosen. */
  startSession: (profile: AgentProgramProfile) => void;
  /** Opens the dialog that changes the row's agent name. */
  rename: (row: AgentRowData) => void;
}

/** Why a paused agent's program can't start a session, on its row. */
const START_PAUSED = "Paused. Resume it to start a session.";

/**
 * The row's status line: what it reads, then whether and when it was used; for an agent added
 * in the app that has not reached RIM yet, that its setup is not finished; for a paused agent,
 * only that.
 */
function agentStatusLine(row: AgentRowData, channelName?: ChannelName): string {
  if (!row.agent) return "Not connected";
  if (row.agent.paused === true) return "Paused";
  if (row.agent.setupPending === true) return "Setup not finished";
  const used = row.sessionRunning
    ? "Session running"
    : row.lastUsedAt !== null
      ? `Last used ${formatRelativeTime(row.lastUsedAt)}`
      : "Not used yet";
  return `${grantSummary(row.agent, channelName)} · ${used}`;
}

/**
 * One agent in Settings › Agents: its name, who starts it, its status, the projects it reads
 * for, and its actions, which a right click on it opens too. Its name toggles its detail, shown
 * under it.
 *
 * @param row - The agent and the program RIM starts for it.
 * @param expanded - Whether its detail is open.
 * @param onToggle - Opens or closes its detail.
 * @param signInOffered - Whether its program can be signed in to.
 * @param programMissing - Whether RIM can't find its program on this computer.
 * @param actions - What its buttons and menu ask of the page.
 * @param channelName - A listed channel's name, when its workspace's channels have loaded.
 */
export function AgentRow({
  row,
  expanded,
  onToggle,
  signInOffered,
  programMissing,
  actions,
  channelName,
}: {
  row: AgentRowData;
  expanded: boolean;
  onToggle: () => void;
  signInOffered: boolean;
  programMissing: boolean;
  actions: AgentRowActions;
  channelName?: ChannelName;
}) {
  const { agent, profile } = row;
  const name = showInvisibleCharacters(agent?.name ?? profile?.name ?? "");
  const detailId = useId();
  const menuRef = useRef<HTMLButtonElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const contextMenu = useContextMenu();
  const pending = agent?.setupPending === true;
  const paused = agent?.paused === true;

  const items: DropdownMenuItem[] = [
    ...(agent && !pending
      ? [
          {
            id: "reads",
            label: "Choose what it reads",
            onSelect: () => actions.chooseReads(agent),
          },
          {
            id: "posting",
            label: "Choose where it posts…",
            onSelect: () => actions.choosePosting(agent),
          },
          { id: "record", label: "What it was given", onSelect: () => actions.openRecord(agent) },
          { id: "runs", label: "Its runs", onSelect: () => actions.openRuns(agent) },
        ]
      : []),
    ...(profile && agent && signInOffered
      ? [{ id: "sign-in", label: "Sign in", onSelect: () => actions.signIn(profile) }]
      : []),
    ...(agent && paused
      ? [
          {
            id: "resume",
            label: "Resume",
            onSelect: () => useConnectedAgentsStore.getState().resume(agent.id),
          },
        ]
      : agent && !pending
        ? [
            {
              id: "pause",
              label: "Pause",
              onSelect: () => useConnectedAgentsStore.getState().pause(agent.id),
            },
          ]
        : []),
    ...(agent ? [{ id: "rename", label: "Rename…", onSelect: () => actions.rename(row) }] : []),
    ...(profile
      ? [{ id: "edit", label: "Edit program…", onSelect: () => actions.editProgram(profile) }]
      : []),
    {
      id: "remove",
      label: profile || pending ? "Remove" : "Disconnect",
      danger: true,
      separatorBefore: true,
      onSelect: () => actions.remove(row),
    },
  ];

  const menuLabel = `Actions for ${name}`;

  return (
    <li className="space-y-2">
      <div
        {...contextMenu.bind(() => items, { label: menuLabel })}
        className={`rounded-lg border px-4 py-3 ${
          pending
            ? "border-rim-card-failed-line bg-rim-card-failed"
            : "border-rim-line bg-rim-panel"
        }`}
      >
        <div className="flex flex-wrap items-start gap-3">
          {agent ? (
            <button
              type="button"
              data-agent-toggle
              aria-expanded={expanded}
              aria-controls={expanded ? detailId : undefined}
              onClick={onToggle}
              className="min-w-0 flex-1 basis-48 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
            >
              <RowHead name={name} row={row} channelName={channelName} expanded={expanded} />
            </button>
          ) : (
            <div className="min-w-0 flex-1 basis-48">
              <RowHead name={name} row={row} channelName={channelName} />
            </div>
          )}
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {profile && !programMissing && !pending && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Start a session with ${name}`}
                disabled={paused}
                title={paused ? START_PAUSED : undefined}
                onClick={() => actions.startSession(profile)}
              >
                Start a session
              </Button>
            )}
            {agent && pending && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Finish setting up ${name}`}
                onClick={() => actions.finishSetup(agent)}
              >
                Finish setup
              </Button>
            )}
            {agent && pending && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Remove ${name}`}
                onClick={() => actions.remove(row)}
              >
                Remove
              </Button>
            )}
            {agent && !pending && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Choose what ${name} reads`}
                onClick={() => actions.chooseReads(agent)}
              >
                Choose what it reads
              </Button>
            )}
            <Button
              ref={menuRef}
              type="button"
              variant="secondary"
              size="sm"
              aria-label={`More actions for ${name}`}
              aria-haspopup="menu"
              aria-expanded={menuAt !== null}
              onClick={() => {
                if (menuAt) {
                  setMenuAt(null);
                  return;
                }
                const rect = menuRef.current?.getBoundingClientRect();
                setMenuAt({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
              }}
            >
              ⋯
            </Button>
          </div>
        </div>

        {row.projects.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-rim-text-muted">
            <span>Also reads for projects:</span>
            {row.projects.map((project) => {
              const projectName = showInvisibleCharacters(project.projectName);
              return (
                <span key={project.agentId} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Settings of ${projectName}`}
                    onClick={() =>
                      useShellStore.getState().setMainSurface({
                        kind: "project",
                        id: project.projectId,
                        page: "settings",
                      })
                    }
                    className="break-words rounded text-rim-text hover:text-rim-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent"
                  >
                    {projectName}
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Disconnect ${name} in ${projectName}`}
                    onClick={() => actions.disconnectInProject(project.agentId, name, projectName)}
                  >
                    Disconnect
                  </Button>
                </span>
              );
            })}
          </div>
        )}

        {programMissing && profile && (
          <p className="mt-2 break-words text-[13px] text-rim-warm">
            RIM can&apos;t find {profile.program} on this computer. Install it under More, or choose
            Edit program… to point at the one you installed.
          </p>
        )}
      </div>

      {expanded && agent && (
        <div id={detailId}>
          <AgentDetail agent={agent} channelName={channelName} />
        </div>
      )}

      {menuAt && (
        <DropdownMenu
          label={menuLabel}
          position={menuAt}
          anchorRef={menuRef}
          closeOnSelect
          onClose={() => setMenuAt(null)}
          items={items}
        />
      )}
      {contextMenu.menu}
    </li>
  );
}

/** A row's name with its tag, and its status line. */
function RowHead({
  name,
  row,
  channelName,
  expanded,
}: {
  name: string;
  row: AgentRowData;
  channelName?: ChannelName;
  /** Whether the detail is open; absent when the name does not open one. */
  expanded?: boolean;
}) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {expanded !== undefined && (
          <Chevron aria-hidden="true" className="size-3.5 shrink-0 text-rim-text-muted" />
        )}
        <span title={name} className="truncate text-sm font-medium text-rim-text">
          {name}
        </span>
        <span className="shrink-0 rounded-full border border-rim-line px-2 text-xs text-rim-text-muted">
          {row.startedBy === "rim" ? "Started by RIM" : "Started outside RIM"}
        </span>
      </span>
      <span
        className={`block text-[13px] ${
          row.agent?.setupPending === true || row.agent?.paused === true
            ? "text-rim-warm"
            : "text-rim-text-muted"
        }`}
      >
        {agentStatusLine(row, channelName)}
      </span>
    </>
  );
}
