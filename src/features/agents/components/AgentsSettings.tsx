import { useEffect, useMemo, useRef, useState } from "react";

import { logger } from "../../../core/logger";
import { detectPlatform } from "../../../core/runtime/runtime";
import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { runCommandFromClick } from "../../commands/runtime/runFromClick";
import { ConfirmActionDialog } from "../../conversations/components/ConfirmActionDialog";
import { CONNECT_AGENT } from "../../commands/runtime/appCommands/agentCommandIds";
import { settingsTabCommandId } from "../../settings/settingsTabs";
import { rejectOutsideAgentConfirmation } from "../../agent/state/confirmationModalStore";
import { ToggleSwitch } from "../../settings/components/ToggleSwitch";
import { useProjectsStore } from "../../projects/state/useProjectsStore";
import {
  agentBridgeSetEnabled,
  agentBridgeStatus,
  type AgentBridgeStatus,
} from "../api/agentBridge";
import { disconnectAgent } from "../acp/agentPrograms";
import {
  claudeCodeRemoveRim,
  claudeCodeRimEntryIs,
  DESKTOP_ONLY_MESSAGE,
} from "../acp/agentRunner";
import { CloudAgentsSection } from "../cloud/CloudAgentsSection";
import { agentRows, type AgentRow as AgentRowData } from "../runtime/agentRows";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useAgentRecordStore } from "../state/useAgentRecordStore";
import { useAgentSessionDisplayStore } from "../state/useAgentSessionDisplayStore";
import { isLiveStatus, useRunningAgentSessionsStore } from "../state/useAgentSessionsStore";
import { useAgentsSettingsRequestStore } from "../state/useAgentsSettingsRequestStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { usePendingPairingStore } from "../state/usePendingPairingStore";
import { AddAgentWizard } from "./AddAgentWizard";
import { AgentGrantsDialog } from "./AgentGrantsDialog";
import { AgentPluginsDialog } from "./AgentPluginsDialog";
import { AgentPostingDialog } from "./AgentPostingDialog";
import { AgentProgramDialog } from "./AgentProgramDialog";
import { AgentProgramsSection, FORGET_FAILED } from "./AgentProgramsSection";
import { AgentRecordDialog } from "./AgentRecordDialog";
import type { ChannelName } from "./AgentDetail";
import { AgentRenameDialog } from "./AgentRenameDialog";
import { AgentRow, type AgentRowActions } from "./AgentRow";
import { AgentRunsDialog } from "./AgentRunsDialog";
import { AgentSignInDialog } from "./AgentSignInDialog";
import { BRIDGE_SWITCH_LABEL } from "./ConnectedStep";
import { useGrantSources } from "./grantsPickerData";
import { canSignIn, programState, useProgramFacts, type ProgramFacts } from "./programLookup";
import { useStatuses } from "./sessions/useSessionStatuses";

/** What an agent's model provider gets, said under Connection details. */
const PROVIDER_NOTE =
  "An agent runs on your computer with its own model provider. What it reads goes to that provider, and RIM can't see or limit where it goes after that.";

/** What removing an agent adds when RIM also takes itself out of Claude Code's settings. */
const CLAUDE_CODE_REMOVAL_NOTE =
  "This also removes RIM from Claude Code's settings (a backup is kept).";

/** What removing says when Claude Code's settings could not be changed, without a reason. */
const CLAUDE_CODE_REMOVAL_FAILED = "RIM couldn't take itself out of Claude Code's settings.";

/** What every visit to the page says about where what an agent reads goes. */
const READS_NOTE = "Agents read only what you choose. What they read goes to their model provider.";

/** One row of the agent session display settings: what it is, and its switch. */
function DisplayRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="rounded-lg border border-rim-line bg-rim-panel px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-sm font-medium text-rim-text">{label}</div>
          <div className="text-xs text-rim-text-muted">{description}</div>
        </div>
        <ToggleSwitch checked={checked} onChange={onChange} label={label} />
      </div>
    </div>
  );
}

/** How agent sessions are shown: the context use in the sessions list, and the reported cost. */
function AgentSessionDisplaySection() {
  const showListContext = useAgentSessionDisplayStore((s) => s.showListContext);
  const showCost = useAgentSessionDisplayStore((s) => s.showCost);
  const showPlanLimits = useAgentSessionDisplayStore((s) => s.showPlanLimits);
  const setShowListContext = useAgentSessionDisplayStore((s) => s.setShowListContext);
  const setShowCost = useAgentSessionDisplayStore((s) => s.setShowCost);
  const setShowPlanLimits = useAgentSessionDisplayStore((s) => s.setShowPlanLimits);
  return (
    <>
      <DisplayRow
        label="Show context use in the sessions list"
        description="Running sessions show how much of the agent's context is in use, when the agent reports it."
        checked={showListContext}
        onChange={setShowListContext}
      />
      <DisplayRow
        label="Show cost when the agent reports it"
        description="Some agents report a cost for the session. On a subscription plan it can be a price at API rates rather than what you pay."
        checked={showCost}
        onChange={setShowCost}
      />
      <DisplayRow
        label="Show plan limits"
        description="5-hour and weekly limits, when the agent reports them (Claude Code does)."
        checked={showPlanLimits}
        onChange={setShowPlanLimits}
      />
    </>
  );
}

/** Disconnects a program's identity in a project, and says so. */
function disconnectInProject(agentId: string, name: string, projectName: string): void {
  void disconnectAgent(agentId)
    .then(() => toast.success(`Disconnected ${name} in ${projectName}`))
    .catch(() => {
      logger.warn("[RIM:agents] could not disconnect a project identity");
      toast.error("It could not be disconnected");
    });
}

/** The bridge's address and whether it is on, for Connection details. */
function ConnectionDetails({
  status,
  readFailed,
}: {
  status: AgentBridgeStatus | null;
  readFailed: boolean;
}) {
  const state =
    status === null
      ? readFailed
        ? "RIM can't check this setting on this computer."
        : "Checking…"
      : !status.enabled
        ? "Off"
        : status.listening
          ? "On, listening"
          : "On, but not listening";
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-rim-text-muted">Address</dt>
        <dd className="min-w-0 break-all font-mono text-rim-text">
          {status ? `http://127.0.0.1:${status.port}/mcp` : "—"}
        </dd>
        <dt className="text-rim-text-muted">Connections</dt>
        <dd className="text-rim-text">{state}</dd>
      </dl>
      <p className="text-xs text-rim-text-muted">{PROVIDER_NOTE}</p>
    </div>
  );
}

/** One part of More, under its heading. */
function MoreSection({
  title,
  children,
  "data-settings-anchor": anchor,
}: {
  title: string;
  children: React.ReactNode;
  /** The Settings search anchor on its heading. */
  "data-settings-anchor"?: string;
}) {
  return (
    <section aria-label={title} className="space-y-3">
      <h3 data-settings-anchor={anchor} className="text-base font-semibold text-rim-text">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** The ids of the profiles with a session running now. */
function useLiveSessionProfileIds(): ReadonlySet<string> {
  const sessions = useRunningAgentSessionsStore((s) => s.sessions);
  const statuses = useStatuses(sessions);
  return useMemo(
    () =>
      new Set(
        Object.entries(sessions).flatMap(([key, session]) => {
          const status = statuses[key];
          const { profileId } = session.getSnapshot();
          return status !== undefined && isLiveStatus(status) && profileId !== null
            ? [profileId]
            : [];
        }),
      ),
    [sessions, statuses],
  );
}

/** The key of a row, which its detail is opened by. */
function rowKey(row: AgentRowData): string {
  return row.agent?.id ?? `profile:${row.profile?.id ?? ""}`;
}

/** An agent or a program about to be removed, as the confirmation names it. */
interface Removing {
  agentId: string;
  name: string;
  /** Whether RIM starts it, so removing it also removes its program. */
  program: boolean;
  /** Whether its setup was never finished, so it never reached RIM. */
  pending: boolean;
  /** The hash of its agent's token, `null` without an agent. */
  tokenHash: string | null;
}

/**
 * Takes RIM out of Claude Code's settings when they still hold the token of the agent with
 * `tokenHash`, and says so when that fails.
 */
function removeFromClaudeCode(tokenHash: string): void {
  claudeCodeRemoveRim(tokenHash).catch((error: unknown) => {
    logger.warn("[RIM:agents] could not take RIM out of Claude Code's settings");
    toast.error(
      error instanceof Error && error.message !== "" ? error.message : CLAUDE_CODE_REMOVAL_FAILED,
    );
  });
}

/** The Agents tab of the settings: one list of agents, adding one, and More. */
export function AgentsSettings() {
  return detectPlatform() === "desktop" ? <DesktopAgentsSettings /> : <AgentsPage facts={null} />;
}

/** The page on the desktop app, with the installer and the program lookup its rows share. */
function DesktopAgentsSettings() {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const facts = useProgramFacts(profiles);
  return <AgentsPage facts={facts} />;
}

/**
 * The page itself.
 *
 * @param facts - The installer and program lookup on the desktop app, `null` on the web.
 */
function AgentsPage({ facts }: { facts: ProgramFacts | null }) {
  const desktop = facts !== null;
  const allAgents = useConnectedAgentsStore((s) => s.agents);
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const projects = useProjectsStore((s) => s.projects);
  const entries = useAgentRecordStore((s) => s.entries);
  const liveSessionProfileIds = useLiveSessionProfileIds();
  const rows = useMemo(
    () =>
      agentRows({
        agents: allAgents,
        profiles,
        projects,
        recordEntries: entries,
        liveSessionProfileIds,
      }),
    [allAgents, profiles, projects, entries, liveSessionProfileIds],
  );
  const [status, setStatus] = useState<AgentBridgeStatus | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [removing, setRemoving] = useState<Removing | null>(null);
  // The token hash whose agent's entry Claude Code's settings were last found to hold.
  const [claudeEntryOf, setClaudeEntryOf] = useState<string | null>(null);
  const claudeEntry = claudeEntryOf !== null && removing?.tokenHash === claudeEntryOf;
  const [renaming, setRenaming] = useState<AgentRowData | null>(null);
  const [choosing, setChoosing] = useState<ConnectedAgent | null>(null);
  const [choosingPostingOf, setChoosingPostingOf] = useState<string | null>(null);
  const choosingPosting = allAgents.find((agent) => agent.id === choosingPostingOf);
  const [choosingPlugins, setChoosingPlugins] = useState<ConnectedAgent | null>(null);
  const [viewing, setViewing] = useState<ConnectedAgent | null>(null);
  const [viewingAll, setViewingAll] = useState(false);
  const [runsOf, setRunsOf] = useState<ConnectedAgent | null>(null);
  const [allRuns, setAllRuns] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  // Adding an agent: `{}` for a new one, or the agent whose setup is being finished.
  const [adding, setAdding] = useState<{ finishing?: ConnectedAgent } | null>(null);
  const [editing, setEditing] = useState<AgentProgramProfile | null>(null);
  const [signingIn, setSigningIn] = useState<AgentProgramProfile | null>(null);
  // While the person has neither opened nor closed a detail (`undefined`), the only row is open.
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);
  const shownKey =
    openKey === undefined ? (rows.length === 1 && rows[0].agent ? rowKey(rows[0]) : null) : openKey;
  const { lists, workspaces } = useGrantSources();
  const channelName = useMemo<ChannelName>(() => {
    const titles = new Map<string, string>();
    workspaces.forEach((workspace, index) => {
      for (const channel of lists[index]?.data?.items ?? []) {
        if (channel.title) titles.set(`${workspace.id}\u0000${channel.id}`, channel.title);
      }
    });
    return (workspaceId, channelId) => titles.get(`${workspaceId}\u0000${channelId}`) ?? null;
  }, [workspaces, lists]);
  const saving = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!desktop) return;
    let live = true;
    agentBridgeStatus()
      .then((current) => {
        if (live) setStatus(current);
      })
      .catch(() => {
        logger.warn("[RIM:agents] could not read the bridge's status");
        if (live) setReadFailed(true);
      });
    return () => {
      live = false;
    };
  }, [desktop]);

  // Looks whether Claude Code's settings hold the token of the agent about to be removed.
  const removingHash = desktop ? (removing?.tokenHash ?? null) : null;
  useEffect(() => {
    if (removingHash === null) return;
    let live = true;
    claudeCodeRimEntryIs(removingHash)
      .then((found) => {
        if (live) setClaudeEntryOf(found ? removingHash : null);
      })
      .catch(() => {
        logger.warn("[RIM:agents] could not look at Claude Code's settings");
      });
    return () => {
      live = false;
    };
  }, [removingHash]);

  // Opens what a command asked for: one agent's dialog, the whole record or every run.
  useEffect(() => {
    const take = () => {
      const request = useAgentsSettingsRequestStore.getState().take();
      if (!request) return;
      if (request.kind === "allRuns") return setAllRuns(true);
      if (request.kind === "record" && request.agentId === undefined) return setViewingAll(true);
      if (request.kind === "clearRecord") return setClearingAll(true);
      if (request.kind === "connect") return setAdding({});
      const agent = useConnectedAgentsStore
        .getState()
        .agents.find((candidate) => candidate.id === request.agentId);
      if (!agent) {
        toast.info("That agent is no longer connected");
        return;
      }
      if (typeof agent.projectId !== "string") setOpenKey(agent.id);
      if (request.kind === "disconnect") setRemoving(removingOf(agent));
      else if (request.kind === "chooseReads") setChoosing(agent);
      else if (request.kind === "choosePlugins") setChoosingPlugins(agent);
      else if (request.kind === "runs") setRunsOf(agent);
      else if (request.kind === "finishSetup") {
        if (agent.setupPending === true) setAdding({ finishing: agent });
      } else setViewing(agent);
    };
    take();
    return useAgentsSettingsRequestStore.subscribe(take);
  }, []);

  const change = (enabled: boolean) => {
    if (status === null || saving.current) return;
    setStatus({ ...status, enabled, listening: enabled, error: null });
    saving.current = true;
    agentBridgeSetEnabled(enabled)
      .then((current) => {
        setStatus(current);
        if (!enabled) {
          usePendingPairingStore.getState().reset();
          rejectOutsideAgentConfirmation();
        }
      })
      .catch(() => {
        logger.warn("[RIM:agents] could not save whether agents may connect");
        setStatus(status);
        toast.error("The setting could not be saved");
      })
      .finally(() => {
        saving.current = false;
      });
  };

  const actions: AgentRowActions = {
    chooseReads: setChoosing,
    choosePosting: (agent) => setChoosingPostingOf(agent.id),
    openRecord: setViewing,
    openRuns: setRunsOf,
    signIn: setSigningIn,
    editProgram: setEditing,
    remove: (row) => {
      const agentId = row.agent?.id ?? row.profile?.agentId;
      if (agentId === undefined) return;
      setRemoving({
        agentId,
        name: row.agent?.name ?? row.profile?.name ?? "",
        program: row.profile !== null,
        pending: row.agent?.setupPending === true,
        tokenHash: row.agent?.tokenHash ?? null,
      });
    },
    rename: setRenaming,
    disconnectInProject,
    finishSetup: (agent) => setAdding({ finishing: agent }),
    startSession: (profile) =>
      useStartAgentSessionStore
        .getState()
        .showFor({ projectId: null, profileId: profile.id, folder: null }),
  };

  const addButton = (
    <Button ref={addRef} type="button" onClick={() => void runCommandFromClick(CONNECT_AGENT)}>
      Add an agent
    </Button>
  );
  const hasAgents = rows.some((row) => row.agent !== null);

  return (
    <div ref={rootRef} className="space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2
            data-settings-anchor="agents.your-agents"
            className="text-base font-semibold text-rim-text"
          >
            Agents
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {desktop && (
              <div className="flex items-center gap-3">
                <span className="text-sm text-rim-text">{BRIDGE_SWITCH_LABEL}</span>
                <ToggleSwitch
                  checked={status?.enabled ?? false}
                  onChange={change}
                  label={BRIDGE_SWITCH_LABEL}
                  disabled={status === null}
                />
              </div>
            )}
            {rows.length > 0 && addButton}
          </div>
        </div>
        <p className="text-sm text-rim-text-muted">
          Coding agents on this computer that can read the channels you choose.
        </p>
        <p className="text-sm text-rim-text-muted">{READS_NOTE}</p>
        <p className="text-[13px] text-rim-text-muted">
          Looking for the assistant built into RIM? It&apos;s under{" "}
          <button
            type="button"
            onClick={() => void runCommandFromClick(settingsTabCommandId("agent"))}
            className="text-rim-accent underline-offset-2 hover:underline"
          >
            Assistant
          </button>
          .
        </p>
        {status?.enabled && !status.listening && (
          <p role="alert" className="text-xs text-rim-danger">
            RIM could not start listening: {status.error}. Close whatever else is using port{" "}
            {status.port}, then turn this off and on again.
          </p>
        )}
        {readFailed && (
          <p className="text-xs text-rim-text-muted">
            RIM can&apos;t check this setting on this computer.
          </p>
        )}
        {status && !status.enabled && hasAgents && (
          <p className="text-xs text-rim-text-muted">
            These stay connected, but cannot reach RIM while this is off.
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-rim-text-muted">No agents yet.</p>
          {addButton}
        </div>
      ) : (
        <ul aria-label="Your agents" className="space-y-2">
          {rows.map((row) => {
            const key = rowKey(row);
            const state = row.profile && facts ? programState(row.profile, facts.found) : null;
            return (
              <AgentRow
                key={key}
                row={row}
                expanded={shownKey === key}
                onToggle={() => setOpenKey(shownKey === key ? null : key)}
                signInOffered={
                  row.profile !== null && facts !== null && canSignIn(row.profile, facts)
                }
                programMissing={state === "not_found" || state === "add_again"}
                actions={actions}
                channelName={channelName}
              />
            );
          })}
        </ul>
      )}

      {!desktop && <p className="text-sm text-rim-text-muted">{DESKTOP_ONLY_MESSAGE}</p>}

      <details className="rounded-lg border border-rim-line">
        <summary className="cursor-pointer rounded-lg px-4 py-3 text-sm font-medium text-rim-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-rim-accent">
          More
        </summary>
        <div className="space-y-6 border-t border-rim-line px-4 py-4">
          {facts && (
            <MoreSection title="Supported agents" data-settings-anchor="agents.supported">
              <AgentProgramsSection facts={facts} />
            </MoreSection>
          )}
          <CloudAgentsSection />
          {desktop && (
            <MoreSection title="Agent session display" data-settings-anchor="agents.agent-sessions">
              <AgentSessionDisplaySection />
            </MoreSection>
          )}
          {desktop && (
            <MoreSection title="Connection details" data-settings-anchor="agents.connection">
              <ConnectionDetails status={status} readFailed={readFailed} />
            </MoreSection>
          )}
        </div>
      </details>

      {renaming && renaming.agent && (
        <AgentRenameDialog
          agent={renaming.agent}
          profile={renaming.profile}
          onClose={() => setRenaming(null)}
        />
      )}
      {choosing && <AgentGrantsDialog agent={choosing} onClose={() => setChoosing(null)} />}
      {choosingPosting && (
        <AgentPostingDialog
          agent={choosingPosting}
          onChooseReads={() => {
            setChoosingPostingOf(null);
            setChoosing(choosingPosting);
          }}
          onClose={() => setChoosingPostingOf(null)}
        />
      )}
      {choosingPlugins && (
        <AgentPluginsDialog agent={choosingPlugins} onClose={() => setChoosingPlugins(null)} />
      )}
      {viewing && <AgentRecordDialog agent={viewing} onClose={() => setViewing(null)} />}
      {viewingAll && <AgentRecordDialog agent={null} onClose={() => setViewingAll(false)} />}
      {runsOf && <AgentRunsDialog agent={runsOf} onClose={() => setRunsOf(null)} />}
      {allRuns && <AgentRunsDialog agent={null} onClose={() => setAllRuns(false)} />}
      {clearingAll && (
        <AgentRecordDialog agent={null} startWithClear onClose={() => setClearingAll(false)} />
      )}
      {editing && (
        <AgentProgramDialog
          target={{ mode: "edit", profile: editing }}
          onClose={() => setEditing(null)}
        />
      )}
      {signingIn && <AgentSignInDialog profile={signingIn} onClose={() => setSigningIn(null)} />}

      {adding && (
        <AddAgentWizard
          status={status}
          onTurnOn={change}
          facts={facts}
          finishing={adding.finishing}
          onClose={() => setAdding(null)}
          onChooseReads={(agentId) => {
            const agent = useConnectedAgentsStore
              .getState()
              .agents.find((candidate) => candidate.id === agentId);
            if (!agent) return;
            setOpenKey(agent.id);
            setChoosing(agent);
          }}
        />
      )}

      {removing && (
        <ConfirmActionDialog
          title={`${removing.program || removing.pending ? "Remove" : "Disconnect"} ${showInvisibleCharacters(removing.name)}?`}
          description={`${
            removing.pending
              ? "Its token stops working."
              : removing.program
                ? "RIM won't start it any more, and disconnects the agent it made for it. What the agent has already read stays with it."
                : "It will not be able to reach RIM any more. It keeps nothing RIM can take back: what it has already read stays with it."
          }${claudeEntry ? ` ${CLAUDE_CODE_REMOVAL_NOTE}` : ""}`}
          confirmLabel={removing.program || removing.pending ? "Remove" : "Disconnect"}
          danger
          onConfirm={() => {
            const cleanUp = claudeEntry ? removing.tokenHash : null;
            void disconnectAgent(removing.agentId).then((forgotten) => {
              if (!forgotten) toast.error(FORGET_FAILED);
              if (cleanUp !== null) removeFromClaudeCode(cleanUp);
            });
            setRemoving(null);
            // The row that opened the dialog goes with the agent: focus moves to the first
            // agent left in the list, or to Add an agent.
            setTimeout(() => {
              const next =
                rootRef.current?.querySelector<HTMLElement>("[data-agent-toggle]") ??
                addRef.current;
              next?.focus();
            });
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

/** The confirmation for removing an agent a command picked. */
function removingOf(agent: ConnectedAgent): Removing {
  const program = useAgentProgramsStore
    .getState()
    .profiles.some((profile) => profile.agentId === agent.id);
  return {
    agentId: agent.id,
    name: agent.name,
    program,
    pending: agent.setupPending === true,
    tokenHash: agent.tokenHash,
  };
}
