import { useEffect, useRef, useState } from "react";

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
import {
  agentBridgeSetEnabled,
  agentBridgeStatus,
  type AgentBridgeStatus,
} from "../api/agentBridge";
import { cn } from "../../../shared/ui/cn";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { plural } from "../runtime/runs";
import { useAgentSessionDisplayStore } from "../state/useAgentSessionDisplayStore";
import { useAgentRecordStore } from "../state/useAgentRecordStore";
import { useAgentsSettingsRequestStore } from "../state/useAgentsSettingsRequestStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { usePendingPairingStore } from "../state/usePendingPairingStore";
import { AgentDetail, grantSummary, runCount } from "./AgentDetail";
import { AgentGrantsDialog } from "./AgentGrantsDialog";
import { AgentPluginsDialog } from "./AgentPluginsDialog";
import { AgentRecordDialog } from "./AgentRecordDialog";
import { AgentRunsDialog } from "./AgentRunsDialog";
import { BRIDGE_SWITCH_LABEL, ConnectAgentDialog } from "./ConnectAgentDialog";
import { disconnectAgent } from "../acp/agentPrograms";
import { useAgentProgramsStore } from "../state/useAgentProgramsStore";
import { AgentProgramsSection, FORGET_FAILED } from "./AgentProgramsSection";
import { CloudAgentsSection } from "../cloud/CloudAgentsSection";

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
      <h3 className="text-base font-semibold text-rim-text">Agent sessions</h3>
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

/** The Agents tab of the settings: whether agents may connect, and the ones that are. */
export function AgentsSettings() {
  const agents = useConnectedAgentsStore((s) => s.agents);
  const profiles = useAgentProgramsStore((s) => s.profiles);
  const [status, setStatus] = useState<AgentBridgeStatus | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectedAgent | null>(null);
  const [choosing, setChoosing] = useState<ConnectedAgent | null>(null);
  const [choosingPlugins, setChoosingPlugins] = useState<ConnectedAgent | null>(null);
  const [viewing, setViewing] = useState<ConnectedAgent | null>(null);
  const [viewingAll, setViewingAll] = useState(false);
  const [runsOf, setRunsOf] = useState<ConnectedAgent | null>(null);
  const [allRuns, setAllRuns] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [connectingNew, setConnectingNew] = useState(false);
  const entries = useAgentRecordStore((s) => s.entries);
  const hasRecord = entries.length > 0;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    agents.find((agent) => agent.id === selectedId) ?? (agents.length === 1 ? agents[0] : null);
  const saving = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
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
  }, []);

  // Opens what a command asked for: one agent's dialog, the whole record or every run.
  useEffect(() => {
    const take = () => {
      const request = useAgentsSettingsRequestStore.getState().take();
      if (!request) return;
      if (request.kind === "allRuns") return setAllRuns(true);
      if (request.kind === "record" && request.agentId === undefined) return setViewingAll(true);
      if (request.kind === "clearRecord") return setClearingAll(true);
      if (request.kind === "connect") return setConnectingNew(true);
      const agent = useConnectedAgentsStore
        .getState()
        .agents.find((candidate) => candidate.id === request.agentId);
      if (!agent) {
        toast.info("That agent is no longer connected");
        return;
      }
      setSelectedId(agent.id);
      if (request.kind === "disconnect") setDisconnecting(agent);
      else if (request.kind === "chooseReads") setChoosing(agent);
      else if (request.kind === "choosePlugins") setChoosingPlugins(agent);
      else if (request.kind === "runs") setRunsOf(agent);
      else setViewing(agent);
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

  return (
    <div ref={rootRef} className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Agents</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          Programs on this computer, such as Claude Code or Codex, that RIM connects to or starts.
          Optional: RIM works the same without them. The assistant built into RIM is set up in{" "}
          <button
            type="button"
            onClick={() => void runCommandFromClick(settingsTabCommandId("agent"))}
            className="text-rim-accent underline-offset-2 hover:underline"
          >
            Assistant
          </button>
          .
        </p>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-semibold text-rim-text">Agents that connect to RIM</h3>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void runCommandFromClick(CONNECT_AGENT)}
        >
          Connect an agent
        </Button>
      </div>

      <div className="rounded-lg border border-rim-line bg-rim-panel px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-sm font-medium text-rim-text">{BRIDGE_SWITCH_LABEL}</div>
            <div className="text-xs text-rim-text-muted">
              An agent runs on your computer with its own model provider. What it reads goes to that
              provider, and RIM can&apos;t see or limit where it goes after that. Nothing can read
              your conversations until you connect it and choose what it may read.
            </div>
          </div>
          <ToggleSwitch
            checked={status?.enabled ?? false}
            onChange={change}
            label={BRIDGE_SWITCH_LABEL}
            disabled={status === null}
          />
        </div>
        {status?.enabled && !status.listening && (
          <p role="alert" className="mt-2 text-xs text-rim-danger">
            RIM could not start listening: {status.error}. Close whatever else is using port{" "}
            {status.port}, then turn this off and on again.
          </p>
        )}
        {readFailed && (
          <p className="mt-2 text-xs text-rim-text-muted">
            RIM can&apos;t check this setting on this computer.
          </p>
        )}
      </div>

      {agents.length === 0 ? (
        <div className="space-y-1">
          <p className="text-sm text-rim-text-muted">Nothing is connected.</p>
          <p className="text-sm text-rim-text-muted">
            Use <strong>Connect an agent</strong> for Codex, opencode, Gemini CLI, GitHub Copilot,
            Cursor, VS Code or any other MCP tool. Claude Code can also connect itself with
            RIM&apos;s plugin.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {status && !status.enabled && (
            <p className="text-sm text-rim-text-muted">
              These stay connected, but cannot reach RIM while this is off.
            </p>
          )}
          <ul className="space-y-2">
            {agents.map((agent) => {
              const name = showInvisibleCharacters(agent.name);
              const runs = runCount(entries, agent.id);
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === agent.id}
                    onClick={() => setSelectedId(agent.id)}
                    className={cn(
                      "w-full rounded-lg border px-4 py-3 text-left transition-colors",
                      selected?.id === agent.id
                        ? "border-rim-accent/40 bg-rim-panel-soft"
                        : "border-rim-line bg-rim-panel hover:bg-rim-panel-soft",
                    )}
                  >
                    <span className="block break-words text-sm font-medium text-rim-text">
                      {name}
                    </span>
                    <span className="block text-xs text-rim-text-muted">
                      Connected {new Date(agent.pairedAt).toLocaleString()} · {grantSummary(agent)}
                      {runs > 0 && ` · ${plural(runs, "run", "runs")}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AgentProgramsSection />

      <CloudAgentsSection />

      {detectPlatform() === "desktop" && <AgentSessionDisplaySection />}

      {selected && <AgentDetail agent={selected} />}

      {hasRecord && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void runCommandFromClick("agents.open_record")}
          >
            What agents were given
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void runCommandFromClick("agents.open_runs")}
          >
            All runs
          </Button>
        </div>
      )}

      {choosing && <AgentGrantsDialog agent={choosing} onClose={() => setChoosing(null)} />}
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

      {connectingNew && (
        <ConnectAgentDialog
          status={status}
          onTurnOn={change}
          onClose={() => setConnectingNew(false)}
          onChooseReads={(agentId) => {
            const agent = useConnectedAgentsStore
              .getState()
              .agents.find((candidate) => candidate.id === agentId);
            if (!agent) return;
            setSelectedId(agent.id);
            setChoosing(agent);
          }}
        />
      )}

      {disconnecting && (
        <ConfirmActionDialog
          title={`Disconnect ${showInvisibleCharacters(disconnecting.name)}?`}
          description={
            profiles.some((profile) => profile.agentId === disconnecting.id)
              ? "It will not be able to reach RIM any more, and RIM removes it from Agents RIM starts. It keeps nothing RIM can take back: what it has already read stays with it."
              : "It will not be able to reach RIM any more. It keeps nothing RIM can take back: what it has already read stays with it."
          }
          confirmLabel="Disconnect"
          danger
          onConfirm={() => {
            void disconnectAgent(disconnecting.id).then((forgotten) => {
              if (!forgotten) toast.error(FORGET_FAILED);
            });
            setDisconnecting(null);
            // The detail that opened the dialog goes with the agent: focus moves to the next
            // agent in the list, or to the switch above it.
            setTimeout(() => {
              rootRef.current
                ?.querySelector<HTMLElement>('button[aria-pressed], [role="switch"]')
                ?.focus();
            });
          }}
          onClose={() => setDisconnecting(null)}
        />
      )}
    </div>
  );
}
