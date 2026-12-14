import { useCallback, useEffect, useRef, useState } from "react";

import { logger } from "../../../core/logger";
import { toast } from "../../../shared/toast";
import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { Dialog } from "../../../shared/ui/Dialog";
import { formatRelativeTime } from "../../../shared/utils/formatTime";
import type { AcpPreset } from "../acp/acpPresets";
import { progressLine } from "../acp/agentInstaller";
import { addAgentProgram } from "../acp/agentPrograms";
import type { AgentBridgeStatus } from "../api/agentBridge";
import {
  ALL_ADD_AGENT_TOOLS,
  OTHER_TOOL,
  toolNamed,
  toolPreset,
  type AddAgentTool,
} from "../runtime/addAgentTools";
import type { AgentGrants } from "../runtime/grants";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { cleanName, mintAgent } from "../runtime/pairing";
import { plural } from "../runtime/runs";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { grantSummary } from "./AgentDetail";
import { AgentGrantsPicker } from "./AgentGrantsPicker";
import { REFUSED_LINE } from "./AgentProgramDialog";
import { AgentSignInDialog } from "./AgentSignInDialog";
import { offerLine, presetRowState, type PresetRowState } from "./catalogRows";
import { ClaudeCodeAutoAdd, type UpdatedAgent } from "./ClaudeCodeAutoAdd";
import { BRIDGE_SWITCH_LABEL, ConnectedStep } from "./ConnectedStep";
import { useGrantSources, useGrantsToSave } from "./grantsPickerData";
import type { ProgramFacts } from "./programLookup";

/** A step of the window. */
type Step = "tool" | "how" | "connect" | "access" | "done";

/** Whether RIM starts the agent, or the person runs it themselves with a token. */
type Mode = "rim" | "self";

/** The token shown for an agent the person runs themselves. */
interface ShownToken {
  toolId: string;
  agentId: string;
  name: string;
  token: string;
}

/** What the Access step chose. */
interface Reads {
  /** The name of the first channel ticked, for the example question, or `null`. */
  example: string | null;
}

/** What each step is called in the list of steps. */
const STEP_LABELS: Record<Step, string> = {
  tool: "Tool",
  how: "How it runs",
  connect: "Connect",
  access: "Access",
  done: "Done",
};

/** What the How it runs step says of letting RIM start `tool`. */
function rimStartsLine(tool: AddAgentTool): string {
  return `RIM installs ${tool.label}, you sign in once, and its sessions open right here in RIM. No token, no terminal.`;
}

/** What the How it runs step says of running `tool` oneself; `autoAdd` when RIM can add it. */
function selfRunsLine(tool: AddAgentTool, autoAdd: boolean): string {
  return autoAdd
    ? `You keep using ${tool.label} in your terminal. RIM gives it a token and can add it to ${tool.label}'s settings for you.`
    : `You keep using ${tool.label} where you use it now. RIM gives it a token to connect with.`;
}

/** What the Connect step says under the token of an agent that closing the window keeps. */
const KEPT_LINE =
  "Closing keeps it as Setup not finished in Settings › Agents, where you can finish or remove it.";

const HEADING_CLASS = "text-base font-semibold text-rim-text";

/** Secondary text in the window. */
const NOTE_CLASS = "text-[13px] text-rim-text-muted";

/** Whether a set of grants lets the agent read anything. */
function readsSomething(grants: AgentGrants | undefined): boolean {
  return Object.values(grants ?? {}).some((grant) => grant.all || grant.channelIds.length > 0);
}

/** What a set of grants lets the agent read, in a few words for the list of steps. */
function readsInBrief(grants: AgentGrants | undefined): string {
  const granted = Object.values(grants ?? {});
  if (granted.some((grant) => grant.all)) return "Every channel";
  const channels = granted.reduce((sum, grant) => sum + grant.channelIds.length, 0);
  return channels > 0 ? plural(channels, "channel", "channels") : "Nothing yet";
}

/**
 * Shows a token for an agent the person runs: a new one for the unfinished agent `reuseId`, or
 * for a new agent of the tool, added as not set up. Says so when it fails.
 *
 * @param stillOpen - Whether the window is still open; a new agent is added only while it is.
 * @returns The token to show, or `null`.
 */
async function tokenFor(
  tool: AddAgentTool,
  reuseId: string | null,
  stillOpen: () => boolean,
): Promise<ShownToken | null> {
  try {
    if (reuseId !== null) {
      const token = await useConnectedAgentsStore.getState().rotateToken(reuseId);
      const agent = useConnectedAgentsStore.getState().agents.find((item) => item.id === reuseId);
      if (token === null || !agent) {
        toast.error("That unfinished agent is gone. Add another.");
        return null;
      }
      return { toolId: tool.id, agentId: agent.id, name: agent.name, token };
    }
    const made = await mintAgent(tool.agentName);
    if (made === null || !stillOpen()) return null;
    useConnectedAgentsStore.getState().add({ ...made.agent, setupPending: true });
    return { toolId: tool.id, agentId: made.agent.id, name: made.agent.name, token: made.token };
  } catch {
    logger.warn("[RIM:agents] could not make a token for a new agent");
    toast.error("RIM could not make a token for this agent");
    return null;
  }
}

/** A step's content, which scrolls when the window is too short, and its buttons under it. */
function StepBody({ footer, children }: { footer: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <div className="-mx-1 max-h-[calc(100dvh-15rem)] min-h-0 overflow-y-auto px-1 pb-1">
        {children}
      </div>
      {footer}
    </>
  );
}

/**
 * The list of steps, after a step counter for screen readers: the current one marked, and
 * finished ones with what was chosen in them.
 *
 * @param steps - The steps of this path, in order.
 * @param current - The index of the current step.
 * @param chosen - What was chosen in a step, or `null`.
 */
function StepList({
  steps,
  current,
  chosen,
}: {
  steps: readonly Step[];
  current: number;
  chosen: (step: Step) => string | null;
}) {
  return (
    <>
      <p className="sr-only">
        Step {current + 1} of {steps.length}
      </p>
      <ol aria-label="Steps" className="mb-4 flex gap-2">
        {steps.map((item, at) => {
          const value = at < current ? chosen(item) : null;
          return (
            <li
              key={item}
              aria-current={at === current ? "step" : undefined}
              className="flex min-w-0 flex-1 flex-col gap-1.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-[3px] rounded-sm",
                  at < current
                    ? "bg-rim-success"
                    : at === current
                      ? "bg-rim-accent"
                      : "bg-rim-line",
                )}
              />
              <span
                className={cn(
                  "break-words text-[13px]",
                  at === current ? "font-semibold text-rim-text" : "text-rim-text-muted",
                )}
              >
                {at + 1} {STEP_LABELS[item]}
                {value !== null && ` · ${value}`}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The Back, Cancel and Continue buttons under a step. */
function StepFooter({
  onBack,
  onCancel,
  children,
}: {
  onBack?: () => void;
  onCancel?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
      <div>
        {onBack && (
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}

/** One choice of a step, as a card with a radio button. */
function ChoiceCard({
  name,
  checked,
  onChange,
  title,
  detail,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  detail?: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border bg-rim-panel px-3 py-2.5 text-sm text-rim-text focus-within:outline focus-within:outline-2 focus-within:outline-rim-accent",
        checked ? "border-rim-accent" : "border-rim-line hover:border-rim-text-faint",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-0.5 accent-rim-accent"
      />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        {detail !== undefined && <span className={cn("block", NOTE_CLASS)}>{detail}</span>}
      </span>
    </label>
  );
}

/**
 * The profile that starts a preset's agent, and what its supported agents row would show.
 *
 * @returns The row state and the profile, `undefined` until one starts it.
 */
function usePresetProfile(
  preset: AcpPreset | undefined,
  facts: ProgramFacts | null,
): { state: PresetRowState | null; profile: AgentProgramProfile | undefined } {
  const profiles = useAgentProgramsStore((s) => s.profiles);
  if (!preset || !facts) return { state: null, profile: undefined };
  const { installer, found } = facts;
  const entry = installer.catalog?.agents.find((item) => item.presetId === preset.id);
  const loaded = installer.catalog !== null || installer.catalogError !== null;
  const state = presetRowState(
    preset,
    entry,
    loaded,
    found.has(preset.program) ? found.get(preset.program) : undefined,
    profiles,
  );
  const profile = state.kind === "installed" || state.kind === "found" ? state.profile : undefined;
  return { state, profile };
}

/**
 * The Connect step when RIM starts the agent: installs it or adds the one on this computer, with
 * the installer's progress, then offers signing in once.
 */
function RimConnect({
  preset,
  facts,
  state,
  profile,
  onRunMyself,
}: {
  preset: AcpPreset;
  facts: ProgramFacts;
  state: PresetRowState;
  profile: AgentProgramProfile | undefined;
  onRunMyself: () => void;
}) {
  const { installer } = facts;
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const installing = installer.busy?.presetId === preset.id && installer.busy.action === "install";
  const heard = installer.progress?.presetId === preset.id ? installer.progress : null;
  const error = installer.errors[preset.id];

  const addFound = async () => {
    if (adding) return;
    setAdding(true);
    setProblem(null);
    const installed = state.kind === "installed" ? state.installed : null;
    try {
      const added = await addAgentProgram({
        name: preset.name,
        program: installed?.program ?? preset.program,
        args: installed?.args ?? preset.args,
        defaultFolder: null,
        presetId: preset.id,
      });
      if (added === null) setProblem(REFUSED_LINE);
    } catch (caught) {
      setProblem(
        caught instanceof Error && caught.message !== ""
          ? caught.message
          : `${preset.name} was not added.`,
      );
    } finally {
      setAdding(false);
    }
  };

  if (profile) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm text-rim-success">
          {preset.name} is ready. RIM starts it when you start a session.
        </p>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-rim-line bg-rim-panel px-3 py-2">
          <p className="min-w-0 flex-[1_1_16rem] text-sm text-rim-text">
            If you haven&apos;t used {preset.name} on this computer before, sign in once.
          </p>
          <Button type="button" size="sm" variant="secondary" onClick={() => setSigningIn(true)}>
            Sign in
          </Button>
        </div>
        {signingIn && <AgentSignInDialog profile={profile} onClose={() => setSigningIn(false)} />}
      </div>
    );
  }

  const failed = error !== undefined || problem !== null || state.kind === "unavailable";
  return (
    <div className="space-y-3">
      {state.kind === "checking" && (
        <p className="text-sm text-rim-text-muted">Checking this computer…</p>
      )}
      {state.kind === "install" && (
        <div className="space-y-2">
          <p className="text-sm text-rim-text">
            {preset.name} isn&apos;t on this computer yet. RIM installs it for you.
          </p>
          <p className={NOTE_CLASS}>{offerLine(state.available)}</p>
          <p className={cn("break-all", NOTE_CLASS)}>From {state.available.source}</p>
          <Button
            type="button"
            size="sm"
            isLoading={installing}
            disabled={installer.busy !== null}
            onClick={() => void installer.install(preset)}
          >
            {error !== undefined ? "Try again" : `Install ${preset.name}`}
          </Button>
        </div>
      )}
      {(state.kind === "found" || state.kind === "installed") && (
        <div className="space-y-2">
          <p className="text-sm text-rim-text">
            {preset.name} is on this computer. RIM asks you in a system dialog before it may start
            it.
          </p>
          <Button
            type="button"
            size="sm"
            isLoading={adding}
            disabled={adding || installer.busy !== null}
            onClick={() => void addFound()}
          >
            {problem !== null ? "Try again" : `Add ${preset.name}`}
          </Button>
        </div>
      )}
      {state.kind === "unavailable" && (
        <div className="space-y-1">
          <p className="text-sm text-rim-text">
            RIM can&apos;t install {preset.name} on this computer.
          </p>
          {state.problem !== null && <p className="text-[13px] text-rim-warm">{state.problem}</p>}
        </div>
      )}
      {installing && (
        <p role="status" className={NOTE_CLASS}>
          {heard === null ? "Starting…" : (progressLine(heard) ?? "Finishing…")}
        </p>
      )}
      {error !== undefined && (
        <p role="alert" className="text-sm text-rim-danger">
          {error}
        </p>
      )}
      {problem !== null && (
        <p role="alert" className="text-sm text-rim-danger">
          {problem}
        </p>
      )}
      {failed && (
        <Button type="button" size="sm" variant="ghost" onClick={onRunMyself}>
          Run it myself instead
        </Button>
      )}
    </div>
  );
}

/** The tool whose settings file RIM can write for the person. */
const AUTO_ADD_TOOL_ID = "claude-code";

/**
 * The Connect step when the person runs the agent: the bridge switch while it is off, the choice
 * of reusing an unfinished agent, then the address, the token and the setup; on the desktop app,
 * for Claude Code, first the offer to add it to Claude Code's settings.
 */
function SelfConnect({
  tool,
  status,
  onTurnOn,
  shown,
  kept,
  candidate,
  onGetToken,
  onTokenOut,
  autoAdd,
  updateTarget,
  onUpdatedAgent,
  onRimStarts,
  onOffering,
  onConnected,
}: {
  tool: AddAgentTool;
  status: AgentBridgeStatus | null;
  onTurnOn: (enabled: boolean) => void;
  shown: ShownToken | null;
  /** Whether closing the window keeps the agent of `shown`. */
  kept: boolean;
  /** An unfinished agent of this tool the person may reuse, or `undefined`. */
  candidate: ConnectedAgent | undefined;
  /** Shows a token: a new one for `reuseId`, or for a new agent when it is `null`. */
  onGetToken: (reuseId: string | null) => void;
  /** Called with the agent's id once its token was shown, copied or written for the tool. */
  onTokenOut: (agentId: string) => void;
  /** Whether to offer adding the agent to the tool's settings file for the person. */
  autoAdd: boolean;
  /** A connected agent of the tool that updating its settings gives a new token to. */
  updateTarget: ConnectedAgent | undefined;
  /** Called once updating the tool's settings moved `updateTarget` to a new token. */
  onUpdatedAgent: (updated: UpdatedAgent) => void;
  /** Lets RIM start the tool instead. */
  onRimStarts: (() => void) | undefined;
  /** Called with whether the offer to add the agent to the tool's settings is showing. */
  onOffering: (offering: boolean) => void;
  /** Goes on to Access once the agent has connected after that. */
  onConnected: () => void;
}) {
  const [reuse, setReuse] = useState(true);
  const pending = useConnectedAgentsStore(
    (s) => s.agents.find((agent) => agent.id === shown?.agentId)?.setupPending === true,
  );
  if (status === null) {
    return (
      <p className="text-sm text-rim-text-muted">
        RIM can&apos;t tell whether agents may connect on this computer.
      </p>
    );
  }
  if (!status.enabled) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rim-line bg-rim-panel px-3 py-2">
        <p className="min-w-0 flex-[1_1_16rem] text-sm text-rim-text">
          Agents can&apos;t connect while <strong>{BRIDGE_SWITCH_LABEL}</strong> is off. Turn it on
          to connect {tool.label}.
        </p>
        <Button type="button" size="sm" onClick={() => onTurnOn(true)}>
          Turn on
        </Button>
      </div>
    );
  }
  if (!status.listening) {
    return (
      <p role="alert" className="text-sm text-rim-danger">
        RIM could not start listening: {status.error}. Close whatever else is using port{" "}
        {status.port}, then turn {BRIDGE_SWITCH_LABEL} off and on again in Settings › Agents.
      </p>
    );
  }
  if (shown) {
    const address = `http://127.0.0.1:${status.port}/mcp`;
    const keptLine = kept && pending ? <p className={cn("pt-1", NOTE_CLASS)}>{KEPT_LINE}</p> : null;
    const manual = (
      <ConnectedStep
        name={shown.name}
        token={shown.token}
        address={address}
        toolId={tool.id}
        single={tool.id !== OTHER_TOOL.id}
        onTokenOut={() => onTokenOut(shown.agentId)}
        afterToken={keptLine}
      />
    );
    if (!autoAdd) return manual;
    return (
      <ClaudeCodeAutoAdd
        address={address}
        token={shown.token}
        agentId={shown.agentId}
        updateTarget={updateTarget}
        onUpdatedAgent={onUpdatedAgent}
        onWritten={onTokenOut}
        onRimStarts={onRimStarts}
        onOffering={onOffering}
        onConnected={onConnected}
        note={keptLine}
        manual={manual}
      />
    );
  }
  if (candidate) {
    return (
      <fieldset className="space-y-2">
        <legend className="break-words text-sm text-rim-text">
          There&apos;s already a {showInvisibleCharacters(candidate.name)} whose setup isn&apos;t
          finished.
        </legend>
        <ChoiceCard
          name="add-agent-reuse"
          checked={reuse}
          onChange={() => setReuse(true)}
          title="Use the unfinished one"
          detail="It gets a new token; the old one stops working."
        />
        <ChoiceCard
          name="add-agent-reuse"
          checked={!reuse}
          onChange={() => setReuse(false)}
          title="Add another"
        />
        <Button type="button" size="sm" onClick={() => onGetToken(reuse ? candidate.id : null)}>
          Show the token
        </Button>
      </fieldset>
    );
  }
  return <p className="text-sm text-rim-text-muted">Making a token…</p>;
}

/** The Access step: what the new agent reads, saved only on Continue. */
function AccessStep({
  agent,
  connectedLine,
  onBack,
  onCancel,
  onSaved,
  onSkip,
}: {
  agent: ConnectedAgent;
  /** Says that the agent just connected, or `null`. */
  connectedLine: string | null;
  onBack: () => void;
  onCancel: () => void;
  onSaved: (reads: Reads) => void;
  onSkip: () => void;
}) {
  const [draft, setDraft] = useState<AgentGrants>(() => agent.grants ?? {});
  const { ready, toGrants } = useGrantsToSave();
  const { workspaces, lists } = useGrantSources();
  const ticked = readsSomething(draft);

  const save = () => {
    const grants = toGrants(draft);
    useConnectedAgentsStore.getState().setGrants(agent.id, grants);
    let example: string | null = null;
    workspaces.forEach((workspace, index) => {
      const grant = grants[workspace.id];
      if (example !== null || !grant || grant.all || grant.channelIds.length === 0) return;
      const first = lists[index]?.data?.items.find((item) => item.id === grant.channelIds[0]);
      example = first?.title ?? null;
    });
    onSaved({ example });
  };

  const heading = `What can ${showInvisibleCharacters(agent.name)} read?`;
  return (
    <StepBody
      footer={
        <StepFooter onBack={onBack} onCancel={onCancel}>
          <Button type="button" variant="secondary" onClick={onSkip}>
            Skip for now
          </Button>
          <Button type="button" disabled={!ready || !ticked} onClick={save}>
            Continue
          </Button>
        </StepFooter>
      }
    >
      {connectedLine !== null && (
        <p role="status" className="mb-2 text-sm text-rim-success">
          {connectedLine}
        </p>
      )}
      <h4 className={cn(HEADING_CLASS, "truncate")} title={heading}>
        {heading}
      </h4>
      <div className="mt-2">
        <AgentGrantsPicker draft={draft} onChange={setDraft} />
      </div>
    </StepBody>
  );
}

/**
 * The Done step: what was set up, what to do next, and for an agent the person runs, whether it
 * has connected; one RIM starts connects when a session starts.
 *
 * @param profileId - The program that starts sessions of the tool in RIM, or `null`.
 */
function DoneStep({
  tool,
  mode,
  agentId,
  profileId,
  reads,
  onClose,
  onChooseReads,
}: {
  tool: AddAgentTool;
  mode: Mode;
  agentId: string;
  profileId: string | null;
  reads: Reads | null;
  onClose: () => void;
  onChooseReads: (agentId: string) => void;
}) {
  const agent = useConnectedAgentsStore((s) => s.agents.find((item) => item.id === agentId));
  const nothing = !readsSomething(agent?.grants);
  const seen = agent?.lastSeenAt !== undefined;
  const example = reads?.example ?? null;
  const footer = (
    <StepFooter>
      {profileId !== null && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onClose();
            useStartAgentSessionStore
              .getState()
              .showFor({ projectId: null, profileId, folder: null });
          }}
        >
          {mode === "rim" ? "Start a session" : "Start a session in RIM"}
        </Button>
      )}
      <Button type="button" autoFocus onClick={onClose}>
        Done
      </Button>
    </StepFooter>
  );
  return (
    <StepBody footer={footer}>
      <h4 className={HEADING_CLASS}>{tool.label} is set up</h4>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-rim-text-muted">Tool</dt>
        <dd className="text-rim-text">{tool.label}</dd>
        <dt className="text-rim-text-muted">How it runs</dt>
        <dd className="text-rim-text">{mode === "rim" ? "RIM starts it" : "You run it"}</dd>
        <dt className="text-rim-text-muted">What it reads</dt>
        <dd className="text-rim-text">{agent ? grantSummary(agent) : "Can't read anything yet"}</dd>
      </dl>
      <p role="status" className="mt-3 text-sm text-rim-text">
        {mode === "rim"
          ? `Ready. RIM starts ${tool.label} when you start a session.`
          : agent?.lastSeenAt !== undefined
            ? `Connected ${formatRelativeTime(agent.lastSeenAt)}`
            : `Waiting for ${tool.label} to connect…`}
      </p>
      {nothing ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-rim-line bg-rim-panel px-3 py-2">
          <p className="min-w-0 flex-[1_1_16rem] text-sm text-rim-text">
            {seen
              ? `${tool.label} is connected, but it can't read any channels yet.`
              : `${tool.label} can't read any channels yet. Choose what it reads now or later in Settings › Agents.`}
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              onClose();
              onChooseReads(agentId);
            }}
          >
            Choose what it reads
          </Button>
        </div>
      ) : (
        mode === "self" && (
          <p className="mt-3 text-sm text-rim-text-muted">
            {example !== null
              ? `Open ${tool.label} where you use it and try: “What did the team decide about the release in #${example}?”`
              : `Open ${tool.label} where you use it and ask it about a channel it reads.`}
          </p>
        )
      )}
    </StepBody>
  );
}

/**
 * Adds an agent step by step: the tool, whether RIM starts it or the person runs it, connecting
 * it, what it reads, and whether it has connected. An agent the person runs is added only when
 * its token is shown, marked as not set up until it first reaches RIM. One added here whose token
 * never left the window and that never connected is removed again when the person goes back
 * from Connect, lets RIM start the tool instead, or closes the window before Done.
 *
 * @param status - The bridge's status, `null` while it is not known.
 * @param onTurnOn - Turns on letting agents connect, as the Settings > Agents switch does.
 * @param facts - The installer and the program lookup; `null` where RIM can't start agents.
 * @param finishing - An agent whose setup was not finished: the window opens at Connect for it
 *   and gives it a new token.
 * @param onClose - Closes the window.
 * @param onChooseReads - Opens choosing what the agent reads, given its id.
 */
export function AddAgentWizard({
  status,
  onTurnOn,
  facts,
  finishing,
  onClose,
  onChooseReads,
}: {
  status: AgentBridgeStatus | null;
  onTurnOn: (enabled: boolean) => void;
  facts: ProgramFacts | null;
  finishing?: ConnectedAgent;
  onClose: () => void;
  onChooseReads: (agentId: string) => void;
}) {
  const [finishingTool] = useState(() =>
    finishing ? toolNamed(cleanName(finishing.name) ?? "") : null,
  );
  const [step, setStep] = useState<Step>(finishing ? "connect" : "tool");
  const [toolId, setToolId] = useState<string | null>(finishingTool?.id ?? null);
  const [mode, setMode] = useState<Mode>(finishing ? "self" : "rim");
  const [shownToken, setShownToken] = useState<ShownToken | null>(null);
  const [mintedId, setMintedId] = useState<string | null>(null);
  const [handedOut, setHandedOut] = useState<ReadonlySet<string>>(() => new Set());
  const [offering, setOffering] = useState(false);
  const [justConnected, setJustConnected] = useState(false);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [reads, setReads] = useState<Reads | null>(null);
  const minting = useRef(false);
  const live = useRef(true);
  const wantsToken = useRef(false);
  const closed = useRef(false);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const tool = ALL_ADD_AGENT_TOOLS.find((candidate) => candidate.id === toolId) ?? null;
  const preset = tool && facts ? toolPreset(tool) : undefined;
  const startable = preset !== undefined;
  // Before a tool is chosen, the list counts the longer path.
  const steps: Step[] =
    startable || tool === null
      ? ["tool", "how", "connect", "access", "done"]
      : ["tool", "connect", "access", "done"];
  const index = steps.indexOf(step);
  const shown = shownToken !== null && shownToken.toolId === toolId ? shownToken : null;
  const finishingHere =
    finishing !== undefined && finishingTool !== null && finishingTool.id === toolId;
  const candidate = useConnectedAgentsStore((s) =>
    tool === null || finishingHere
      ? undefined
      : s.agents.find(
          (agent) =>
            agent.projectId === null &&
            agent.setupPending === true &&
            cleanName(agent.name) === tool.agentName,
        ),
  );
  const finishingAgent = useConnectedAgentsStore((s) =>
    finishingHere ? s.agents.find((agent) => agent.id === finishing.id) : undefined,
  );
  const profiles = useAgentProgramsStore((s) => s.profiles);
  // The connected agent of this tool, run by the person, seen most recently.
  const updateTarget = useConnectedAgentsStore((s) => {
    if (tool === null) return undefined;
    let latest: ConnectedAgent | undefined;
    for (const agent of s.agents) {
      if (
        agent.projectId !== null ||
        agent.setupPending === true ||
        cleanName(agent.name) !== tool.agentName ||
        profiles.some((profile) => profile.agentId === agent.id)
      ) {
        continue;
      }
      if (!latest || (agent.lastSeenAt ?? "") > (latest.lastSeenAt ?? "")) latest = agent;
    }
    return latest;
  });
  const { state: presetState, profile } = usePresetProfile(preset, facts);
  let presetProfileId: string | null = null;
  for (const candidateProfile of profiles) {
    if (preset !== undefined && candidateProfile.presetId === preset.id) {
      presetProfileId = candidateProfile.id;
    }
  }
  const bridgeOn = status?.enabled === true && status.listening;

  useEffect(() => {
    wantsToken.current = step === "connect" && mode === "self";
  }, [step, mode]);

  const getToken = useCallback(
    (reuseId: string | null) => {
      if (tool === null || minting.current || closed.current) return;
      minting.current = true;
      void tokenFor(tool, reuseId, () => live.current && wantsToken.current && !closed.current)
        .then((made) => {
          if (made === null || !live.current) return;
          setShownToken(made);
          if (reuseId === null) setMintedId(made.agentId);
        })
        .finally(() => {
          minting.current = false;
        });
    },
    [tool],
  );

  // An agent the person runs gets its token once the step shows it: a new agent's at once, an
  // unfinished one's when the window opened to finish it; with a choice to make, on a click.
  const autoToken: string | null | undefined =
    step === "connect" && mode === "self" && bridgeOn && shown === null
      ? finishingHere
        ? (finishingAgent?.id ?? null)
        : candidate === undefined
          ? null
          : undefined
      : undefined;
  useEffect(() => {
    if (autoToken !== undefined) getToken(autoToken);
  }, [autoToken, getToken]);

  /** Removes the agent added in this window, unless its token left it or it has connected. */
  const dropUnused = () => {
    if (mintedId === null) return;
    const store = useConnectedAgentsStore.getState();
    const agent = store.agents.find((item) => item.id === mintedId);
    if (agent && (handedOut.has(mintedId) || agent.lastSeenAt !== undefined)) return;
    if (agent) store.revoke(mintedId);
    setMintedId(null);
    setShownToken(null);
  };

  const close = () => {
    closed.current = true;
    if (step !== "done") dropUnused();
    onClose();
  };

  const tokenOut = (id: string) =>
    setHandedOut((before) => (before.has(id) ? before : new Set(before).add(id)));

  const updatedAgent = (updated: UpdatedAgent) => {
    dropUnused();
    if (tool === null) return;
    setShownToken({ toolId: tool.id, ...updated });
  };

  const goTo = (next: Step) => setStep(next);
  const back =
    index > 0
      ? () => {
          if (step === "connect") dropUnused();
          goTo(steps[index - 1]);
        }
      : undefined;
  const connectedAgentId = mode === "self" ? (shown?.agentId ?? null) : (profile?.agentId ?? null);
  const accessAgent = useConnectedAgentsStore((s) =>
    agentId === null ? undefined : s.agents.find((agent) => agent.id === agentId),
  );

  const shownAgentId = shown?.agentId ?? null;
  const autoConnected = useCallback(() => {
    if (shownAgentId === null) return;
    setAgentId(shownAgentId);
    setJustConnected(true);
    setStep("access");
  }, [shownAgentId]);

  const chosen = (item: Step): string | null => {
    if (item === "tool") return tool?.label ?? null;
    if (item === "how") return mode === "rim" ? "RIM starts it" : "You run it";
    if (item === "access") return accessAgent ? readsInBrief(accessAgent.grants) : null;
    return null;
  };
  const autoAdd = facts !== null && tool !== null && tool.id === AUTO_ADD_TOOL_ID;

  let body: React.ReactNode;
  let listed = true;
  if (step === "tool") {
    body = (
      <StepBody
        footer={
          <StepFooter onCancel={close}>
            <Button
              type="button"
              disabled={tool === null}
              onClick={() => {
                if (startable) {
                  goTo("how");
                } else {
                  setMode("self");
                  goTo("connect");
                }
              }}
            >
              Continue
            </Button>
          </StepFooter>
        }
      >
        <h4 className={HEADING_CLASS}>Which tool do you want to add?</h4>
        <div
          role="radiogroup"
          aria-label="Tool"
          className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {ALL_ADD_AGENT_TOOLS.map((candidateTool) => (
            <ChoiceCard
              key={candidateTool.id}
              name="add-agent-tool"
              checked={toolId === candidateTool.id}
              onChange={() => {
                setToolId(candidateTool.id);
                setMode("rim");
              }}
              title={candidateTool.label}
              detail={
                facts !== null && toolPreset(candidateTool) !== undefined
                  ? "RIM can start it"
                  : undefined
              }
            />
          ))}
        </div>
      </StepBody>
    );
  } else if (step === "how" && tool !== null) {
    body = (
      <StepBody
        footer={
          <StepFooter onBack={back} onCancel={close}>
            <Button type="button" onClick={() => goTo("connect")}>
              Continue
            </Button>
          </StepFooter>
        }
      >
        <h4 className={HEADING_CLASS}>How does {tool.label} run?</h4>
        <div role="radiogroup" aria-label="How it runs" className="mt-3 space-y-2">
          <ChoiceCard
            name="add-agent-mode"
            checked={mode === "rim"}
            onChange={() => setMode("rim")}
            title="RIM starts it (recommended)"
            detail={rimStartsLine(tool)}
          />
          <ChoiceCard
            name="add-agent-mode"
            checked={mode === "self"}
            onChange={() => setMode("self")}
            title="I run it myself"
            detail={selfRunsLine(tool, autoAdd)}
          />
        </div>
        <p className={cn("mt-3", NOTE_CLASS)}>
          Nothing is shared yet. You choose what it can read in step {steps.indexOf("access") + 1}.
        </p>
      </StepBody>
    );
  } else if (step === "connect" && tool !== null) {
    const waitable = mode === "self" && autoAdd && offering;
    body = (
      <StepBody
        footer={
          <StepFooter onBack={back} onCancel={close}>
            <Button
              type="button"
              variant={waitable ? "secondary" : "primary"}
              disabled={connectedAgentId === null}
              onClick={() => {
                setAgentId(connectedAgentId);
                setJustConnected(false);
                goTo("access");
              }}
            >
              {waitable ? "Continue without waiting" : "Continue"}
            </Button>
          </StepFooter>
        }
      >
        <h4 className={HEADING_CLASS}>Connect {tool.label}</h4>
        <div className="mt-3">
          {mode === "rim" && preset && facts && presetState ? (
            <RimConnect
              preset={preset}
              facts={facts}
              state={presetState}
              profile={profile}
              onRunMyself={() => setMode("self")}
            />
          ) : (
            <SelfConnect
              tool={tool}
              status={status}
              onTurnOn={onTurnOn}
              shown={shown}
              kept={shown !== null && (shown.agentId !== mintedId || handedOut.has(shown.agentId))}
              candidate={candidate}
              onGetToken={getToken}
              onTokenOut={tokenOut}
              autoAdd={autoAdd}
              updateTarget={updateTarget}
              onUpdatedAgent={updatedAgent}
              onRimStarts={
                startable
                  ? () => {
                      dropUnused();
                      setMode("rim");
                    }
                  : undefined
              }
              onOffering={setOffering}
              onConnected={autoConnected}
            />
          )}
        </div>
      </StepBody>
    );
  } else if (step === "access" && tool !== null && accessAgent) {
    body = (
      <AccessStep
        agent={accessAgent}
        connectedLine={justConnected ? `${tool.label} is connected.` : null}
        onBack={() => goTo("connect")}
        onCancel={close}
        onSaved={(picked) => {
          setReads(picked);
          goTo("done");
        }}
        onSkip={() => {
          setReads(null);
          goTo("done");
        }}
      />
    );
  } else if (step === "done" && tool !== null && agentId !== null) {
    body = (
      <DoneStep
        tool={tool}
        mode={mode}
        agentId={agentId}
        profileId={mode === "rim" ? (profile?.id ?? null) : presetProfileId}
        reads={reads}
        onClose={onClose}
        onChooseReads={onChooseReads}
      />
    );
  } else {
    listed = false;
    body = (
      <>
        <p className="text-sm text-rim-text-muted">This agent is no longer connected.</p>
        <StepFooter>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </StepFooter>
      </>
    );
  }

  return (
    <Dialog
      open
      title={finishing ? "Finish setting up the agent" : "Add an agent"}
      maxWidth="max-w-2xl"
      onClose={close}
    >
      {listed && <StepList steps={steps} current={index} chosen={chosen} />}
      {body}
    </Dialog>
  );
}
