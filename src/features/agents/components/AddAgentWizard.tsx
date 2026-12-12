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
  toolNamed,
  toolPreset,
  type AddAgentTool,
} from "../runtime/addAgentTools";
import type { AgentGrants } from "../runtime/grants";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { cleanName, mintAgent } from "../runtime/pairing";
import { useAgentProgramsStore, type AgentProgramProfile } from "../state/useAgentProgramsStore";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { useStartAgentSessionStore } from "../state/useStartAgentSessionStore";
import { grantSummary } from "./AgentDetail";
import { AgentGrantsPicker } from "./AgentGrantsPicker";
import { REFUSED_LINE } from "./AgentProgramDialog";
import { AgentSignInDialog } from "./AgentSignInDialog";
import { offerLine, presetRowState, type PresetRowState } from "./catalogRows";
import { ClaudeCodeAutoAdd } from "./ClaudeCodeAutoAdd";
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

/** What the How it runs step says of each choice. */
const RIM_STARTS_LINE = "Installs it if missing, then signs in. No token, no terminal.";
const SELF_RUNS_LINE = "RIM gives it a token to connect with.";

const HEADING_CLASS = "text-base font-semibold text-rim-text";

/** Whether a set of grants lets the agent read anything. */
function readsSomething(grants: AgentGrants | undefined): boolean {
  return Object.values(grants ?? {}).some((grant) => grant.all || grant.channelIds.length > 0);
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

/** The step counter and the Back, Cancel and Continue buttons under a step. */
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
        {detail !== undefined && (
          <span className="block text-xs text-rim-text-muted">{detail}</span>
        )}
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
          <p className="text-xs text-rim-text-muted">{offerLine(state.available)}</p>
          <p className="break-all text-xs text-rim-text-faint">From {state.available.source}</p>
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
          {state.problem !== null && <p className="text-xs text-rim-warm">{state.problem}</p>}
        </div>
      )}
      {installing && (
        <p role="status" className="text-xs text-rim-text-muted">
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
  candidate,
  onGetToken,
  autoAdd,
  onConnected,
}: {
  tool: AddAgentTool;
  status: AgentBridgeStatus | null;
  onTurnOn: (enabled: boolean) => void;
  shown: ShownToken | null;
  /** An unfinished agent of this tool the person may reuse, or `undefined`. */
  candidate: ConnectedAgent | undefined;
  /** Shows a token: a new one for `reuseId`, or for a new agent when it is `null`. */
  onGetToken: (reuseId: string | null) => void;
  /** Whether to offer adding the agent to the tool's settings file for the person. */
  autoAdd: boolean;
  /** Goes on to Access once the agent has connected after that. */
  onConnected: () => void;
}) {
  const [reuse, setReuse] = useState(true);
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
    const manual = (
      <ConnectedStep name={shown.name} token={shown.token} address={address} toolId={tool.id} />
    );
    if (!autoAdd) return manual;
    return (
      <ClaudeCodeAutoAdd
        address={address}
        token={shown.token}
        agentId={shown.agentId}
        onConnected={onConnected}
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
  onBack,
  onCancel,
  onSaved,
  onSkip,
  counter,
}: {
  agent: ConnectedAgent;
  onBack: () => void;
  onCancel: () => void;
  onSaved: (reads: Reads) => void;
  onSkip: () => void;
  counter: React.ReactNode;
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

  return (
    <>
      {counter}
      <h3 className={HEADING_CLASS}>What can {showInvisibleCharacters(agent.name)} read?</h3>
      <div className="mt-2">
        <AgentGrantsPicker draft={draft} onChange={setDraft} />
      </div>
      <StepFooter onBack={onBack} onCancel={onCancel}>
        <Button type="button" variant="secondary" onClick={onSkip}>
          Skip for now
        </Button>
        <Button type="button" disabled={!ready || !ticked} onClick={save}>
          Continue
        </Button>
      </StepFooter>
    </>
  );
}

/**
 * The Done step: what was set up, what to do next, and for an agent the person runs, whether it
 * has connected; one RIM starts connects when a session starts.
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
  const example = reads?.example ?? null;
  return (
    <>
      <h3 className={HEADING_CLASS}>{tool.label} is set up</h3>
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
            {tool.label} is connected, but it can&apos;t read any channels yet.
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
      <StepFooter>
        {mode === "rim" && profileId !== null && (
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
            Start a session
          </Button>
        )}
        <Button type="button" autoFocus onClick={onClose}>
          Done
        </Button>
      </StepFooter>
    </>
  );
}

/**
 * Adds an agent step by step: the tool, whether RIM starts it or the person runs it, connecting
 * it, what it reads, and whether it has connected. An agent the person runs is added only when
 * its token is shown, marked as not set up until it first reaches RIM; closing before that adds
 * nothing.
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
  const [agentId, setAgentId] = useState<string | null>(null);
  const [reads, setReads] = useState<Reads | null>(null);
  const minting = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const tool = ALL_ADD_AGENT_TOOLS.find((candidate) => candidate.id === toolId) ?? null;
  const preset = tool && facts ? toolPreset(tool) : undefined;
  const startable = preset !== undefined;
  // Before a tool is chosen, the counter counts the longer path.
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
  const { state: presetState, profile } = usePresetProfile(preset, facts);
  const bridgeOn = status?.enabled === true && status.listening;

  const getToken = useCallback(
    (reuseId: string | null) => {
      if (tool === null || minting.current) return;
      minting.current = true;
      void tokenFor(tool, reuseId, () => live.current)
        .then((made) => {
          if (made !== null && live.current) setShownToken(made);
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

  const goTo = (next: Step) => setStep(next);
  const back = index > 0 ? () => goTo(steps[index - 1]) : undefined;
  const connectedAgentId = mode === "self" ? (shown?.agentId ?? null) : (profile?.agentId ?? null);
  const accessAgent = useConnectedAgentsStore((s) =>
    agentId === null ? undefined : s.agents.find((agent) => agent.id === agentId),
  );

  const shownAgentId = shown?.agentId ?? null;
  const autoConnected = useCallback(() => {
    if (shownAgentId === null) return;
    setAgentId(shownAgentId);
    setStep("access");
  }, [shownAgentId]);

  const counter = (
    <p className="mb-1 text-xs text-rim-text-faint">
      Step {index + 1} of {steps.length}
    </p>
  );

  let body: React.ReactNode;
  if (step === "tool") {
    body = (
      <>
        {counter}
        <h3 className={HEADING_CLASS}>Which tool do you want to add?</h3>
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
        <StepFooter onCancel={onClose}>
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
      </>
    );
  } else if (step === "how" && tool !== null) {
    body = (
      <>
        {counter}
        <h3 className={HEADING_CLASS}>How does {tool.label} run?</h3>
        <div role="radiogroup" aria-label="How it runs" className="mt-3 space-y-2">
          <ChoiceCard
            name="add-agent-mode"
            checked={mode === "rim"}
            onChange={() => setMode("rim")}
            title="RIM starts it (recommended)"
            detail={RIM_STARTS_LINE}
          />
          <ChoiceCard
            name="add-agent-mode"
            checked={mode === "self"}
            onChange={() => setMode("self")}
            title="I run it myself"
            detail={SELF_RUNS_LINE}
          />
        </div>
        <StepFooter onBack={back} onCancel={onClose}>
          <Button type="button" onClick={() => goTo("connect")}>
            Continue
          </Button>
        </StepFooter>
      </>
    );
  } else if (step === "connect" && tool !== null) {
    body = (
      <>
        {counter}
        <h3 className={HEADING_CLASS}>Connect {tool.label}</h3>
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
              candidate={candidate}
              onGetToken={getToken}
              autoAdd={facts !== null && tool.id === AUTO_ADD_TOOL_ID}
              onConnected={autoConnected}
            />
          )}
        </div>
        <StepFooter onBack={back} onCancel={onClose}>
          <Button
            type="button"
            disabled={connectedAgentId === null}
            onClick={() => {
              setAgentId(connectedAgentId);
              goTo("access");
            }}
          >
            Continue
          </Button>
        </StepFooter>
      </>
    );
  } else if (step === "access" && accessAgent) {
    body = (
      <AccessStep
        agent={accessAgent}
        counter={counter}
        onBack={() => goTo("connect")}
        onCancel={onClose}
        onSaved={(chosen) => {
          setReads(chosen);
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
      <>
        {counter}
        <DoneStep
          tool={tool}
          mode={mode}
          agentId={agentId}
          profileId={mode === "rim" ? (profile?.id ?? null) : null}
          reads={reads}
          onClose={onClose}
          onChooseReads={onChooseReads}
        />
      </>
    );
  } else {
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
      maxWidth="max-w-xl"
      onClose={onClose}
    >
      {body}
    </Dialog>
  );
}
