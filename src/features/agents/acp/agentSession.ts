/**
 * One session with an agent program RIM started: the run, the ACP session over it, and what the
 * person sees of it, kept as a snapshot that changes as the agent works. Only the person's own
 * calls of {@link AgentSession.prompt} become prompts, but for RIM's fixed note to an agent that
 * doesn't go on by itself when a background command ended, and only {@link
 * AgentSession.answerPermission} answers the agent's permission requests.
 */

import { logger } from "../../../core/logger";
import { agentBridgeStatus, type AgentBridgeStatus } from "../api/agentBridge";
import { claudeCodeRimServers, type ClaudeRimServers } from "./agentRunner";
import type { AgentProgramProfile, PreferredModel } from "../state/useAgentProgramsStore";
import {
  isGenericChip,
  replayedContext,
  type AskSubject,
  type RimReference,
} from "../runtime/askContext";
import {
  AcpClient,
  blockText,
  mergeToolCall,
  type AcpHttpMcpServer,
  type AgentCommand,
  type AgentHello,
  type ContentBlock,
  type OpenedSession,
  type PermissionOption,
  type PermissionOutcome,
  type PermissionRequest,
  type PlanEntry,
  type PlanLimits,
  type SessionConfigOption,
  type SessionCost,
  type SessionMode,
  type SessionModels,
  type SessionSettings,
  type SessionUpdate,
  type StartedTask,
  type SteerOutcome,
  type StopReason,
  type TaskEnd,
  type TaskPatch,
  type ToolCall,
} from "./acpClient";
import {
  AcpRemoteError,
  AcpRunEndedError,
  openAcpConnection,
  type AcpConnection,
} from "./acpConnection";
import { findPreset, type AgentBackground } from "./acpPresets";
import {
  backgroundTaskText,
  endedCommandsPrompt,
  endedNotice,
  isEndedCommandsPrompt,
  toldOfEndNotice,
  type BackgroundTask,
  type EndedCommand,
} from "./backgroundTasks";
import { modelChoiceLabel } from "../components/sessions/modelChoice";

/**
 * Where a session is. It is `working` while a prompt's turn runs and while the agent works by
 * itself, and `waiting` while any request of the agent waits for the person.
 */
export type AgentSessionStatus = "starting" | "ready" | "working" | "waiting" | "ended" | "failed";

/**
 * Whether the agent has RIM's tools in this session: `bridge_off` when agents may not connect
 * to RIM, `agent_cannot` when the agent cannot reach an MCP server over HTTP, `no_identity` when
 * the session's project is gone, so it has no identity to read RIM with.
 */
export type RimToolsState = "available" | "bridge_off" | "agent_cannot" | "no_identity";

/** The name of RIM's MCP server in Claude Code's sessions outside projects, over its own `rim`. */
export const RIM_SERVER_NAME = "rim";

/**
 * The name of RIM's MCP server in every other agent's session outside projects. The agent's own
 * settings can hold a server named `rim`, with another identity, and some agents use that one in
 * place of the session's when the names are the same.
 */
export const SESSION_SERVER_NAME = "rim-session";

/** The name of RIM's MCP server in a project session, apart from any server the agent has. */
export const PROJECT_SERVER_NAME = "rim-project";

/**
 * The name of RIM's MCP server in a project session: {@link PROJECT_SERVER_NAME}, or with a number
 * after it when a rule that turns off one of Claude Code's own servers would also turn it off.
 *
 * @param turnedOff - The rules that turn off Claude Code's own servers in the session.
 */
export function projectServerName(turnedOff: readonly string[]): string {
  const blocked = new Set(turnedOff);
  let name = PROJECT_SERVER_NAME;
  for (let n = 2; blocked.has(serverToolsRule(name)); n += 1) name = `${PROJECT_SERVER_NAME}-${n}`;
  return name;
}

/** The preset of Claude Code, whose own connections to RIM a project session turns off. */
export const CLAUDE_CODE_PRESET = "claude-code";

/**
 * The rule that turns off every tool of one MCP server in Claude Code, as its permission rules
 * match a whole server: `mcp__` and the server's name with each character other than a letter,
 * digit, `_` or `-` written as `_`, up to the first `__`, which Claude Code reads as the end of
 * the server's name.
 *
 * @param name - The server's name, as Claude Code's settings give it.
 * @returns The rule, such as `mcp__rim-local`.
 */
export function serverToolsRule(name: string): string {
  const normal = name.replace(/[^a-zA-Z0-9_-]/gu, "_");
  const server = `mcp__${normal}__tool`.split("__")[1];
  return `mcp__${server === "" ? normal : server}`;
}

/** One entry of a session's transcript, in the order things happened. */
export type TranscriptItem =
  | {
      kind: "user";
      id: string;
      text: string;
      /** What the prompt was about, as its chip said, when the person attached something. */
      about?: string;
      /**
       * The channel, or the message in it, a replayed prompt's context points at, so its chip can
       * be named when the agent did not replay the name.
       */
      aboutReference?: RimReference;
      /** The agent's message id of a prompt it replayed, when it sent one. */
      messageId?: string;
      /** The name of the team's lead that sent this prompt; absent for the person's own. */
      fromLead?: string;
      /** Set when it was sent while a turn ran. */
      midTurn?: true;
    }
  | {
      kind: "agent_message" | "thought";
      id: string;
      /** The agent's message id, or `null` when it sends none. */
      messageId: string | null;
      /** The message's content, adjacent text chunks joined into one block. */
      content: ContentBlock[];
    }
  | { kind: "tool_call"; id: string; call: ToolCall }
  | { kind: "plan"; id: string; entries: PlanEntry[] }
  | { kind: "notice"; id: string; tone: "info" | "error"; text: string }
  /** A message the agent posted in RIM without asking the person, by its ids. */
  | { kind: "rim_post"; id: string; workspaceId: string; channelId: string; messageId: string };

/** A prompt of the person's in the transcript. */
type UserItem = Extract<TranscriptItem, { kind: "user" }>;

/** Whether an entry is a message sent while a turn ran. */
function isMidTurn(item: TranscriptItem | undefined): boolean {
  return item?.kind === "user" && item.midTurn === true;
}

/** A permission request waiting for the person. */
export interface PendingPermission {
  /** RIM's id for this request, which {@link AgentSession.answerPermission} takes. */
  requestId: string;
  /** The tool call it is about, merged with what the request said of it. */
  toolCall: ToolCall;
  options: PermissionOption[];
}

/** Everything the person sees of a session. Replaced, never changed, on every change. */
export interface AgentSessionSnapshot {
  status: AgentSessionStatus;
  /** The profile the session runs, or `null` before it starts. */
  profileId: string | null;
  /** What the person calls the agent. */
  name: string;
  /** The session's folder. */
  cwd: string | null;
  /** The ACP session id, once the agent opened it. */
  sessionId: string | null;
  /** The title the agent gave the session, once it did. */
  title: string | null;
  /** What the agent said about itself, once it did. */
  agent: AgentHello | null;
  transcript: readonly TranscriptItem[];
  pendingPermissions: readonly PendingPermission[];
  /** The agent's older modes; the header shows them only without config options. */
  modes: readonly SessionMode[];
  currentModeId: string | null;
  /** The agent's `select` config options, in its order, empty when it offers none. */
  configOptions: readonly SessionConfigOption[];
  /** The agent's older model list; the header shows it only without config options. */
  models: SessionModels | null;
  /** The agent's slash commands. */
  commands: readonly AgentCommand[];
  /** Whether RIM's tools are in the session, once it opened. */
  rimTools: RimToolsState | null;
  /** The connected agent RIM's tools in this session read as, or `null` with none. */
  rimAgentId: string | null;
  /**
   * The servers of Claude Code's own settings that point at RIM and that this session turned
   * off, or `null` when none were looked for: outside projects, or for another agent.
   */
  ownRimConnectionsOff: string[] | null;
  /**
   * Whether Claude Code's settings could be read when they were looked at, or `null` when they
   * were not.
   */
  claudeSettingsReadable: boolean | null;
  /** Why the session failed, as a sentence. */
  error: string | null;
  /**
   * Whether the agent answered that the person has to sign in first, when opening the session
   * or taking a prompt.
   */
  needsSignIn: boolean;
  /** The prompt the agent refused for want of signing in, sent again on a retry, or `null`. */
  retryPrompt: RetryPrompt | null;
  /** The last lines the program wrote to stderr, when it ended. */
  stderrTail: readonly string[];
  /** How much of the context window the agent last said is in use, or `null` before it did. */
  usage: SessionUsage | null;
  /**
   * Whether the agent reports context use: `unknown` until a usage update arrives or a turn ends,
   * not cancelled, without one; then `yes` or `no`.
   */
  usageReported: "unknown" | "yes" | "no";
  /** The plan limits the agent last reported, by window, or `null` before it reported any. */
  planLimits: PlanLimits | null;
  /** The messages the person wrote while the agent worked, oldest first, not sent yet. */
  queued: readonly QueuedPrompt[];
  /** What runs in the background now, in the order it started. */
  background: readonly BackgroundTask[];
}

/** What an agent reported about its context window and, when it did, the session's cost. */
export interface SessionUsage {
  /** Tokens in the context window. */
  used: number;
  /** Size of the context window in tokens, as the agent gave it. */
  size: number;
  /** The cost so far as the agent reports it; kept from an earlier update when a later one has none. */
  cost: SessionCost | null;
}

/** What a session reaches outside itself; tests replace these. */
export interface AgentSessionDeps {
  openConnection: typeof openAcpConnection;
  bridgeStatus: () => Promise<AgentBridgeStatus>;
  /** The servers of Claude Code's own settings for a folder that point at RIM's bridge. */
  claudeRimServers: (cwd: string, port: number) => Promise<ClaudeRimServers>;
  /**
   * Hears the models a program's session offered, to keep for the program. Absent in tests that
   * do not look at it.
   */
  modelsOffered?: (
    profileId: string,
    configId: string | null,
    options: { value: string; name: string }[],
    current: string | null,
  ) => void;
}

/**
 * What the person attached to a prompt besides their words: links and hints that name what it is
 * about, or, for a project's brief, its last handoff note and the messages its identity read and
 * recorded, framed as other people's writing.
 */
export interface PromptContext {
  /** What the chip said, kept with the prompt in the transcript. */
  label: string;
  /** The blocks sent after the person's text: only `text` and `resource_link`. */
  blocks: readonly ContentBlock[];
  /** The channel or message the chip was about, kept to put the chip back; never sent. */
  subject?: AskSubject;
  /**
   * Whether the prompt is sent once only: refused for want of signing in, it is not kept to be
   * sent again, as for a prompt carrying messages that were recorded for this send.
   */
  once?: boolean;
}

/** A message the person wrote while the agent worked, waiting to be sent. */
export interface QueuedPrompt {
  id: string;
  text: string;
  context?: PromptContext;
}

/** A prompt's words and what the person attached to them. */
export interface PromptParts {
  text: string;
  context?: PromptContext;
}

/** A prompt as the person sent it, to send again in a new session. */
export interface RetryPrompt {
  text: string;
  context?: PromptContext;
}

/** What starting a session needs. */
export interface StartAgentSession {
  profile: AgentProgramProfile;
  /** The session's folder, a full path. */
  cwd: string;
  /**
   * An earlier ACP session to open again with `session/load` instead of opening a new one; the
   * agent replays its history as updates. Only for an agent that offers `loadSession`.
   */
  reopen?: string;
  /**
   * The identity RIM's tools read as: a project's own, `none` for no RIM tools at all, or, when
   * absent, the profile's.
   */
  identity?: { agentId: string; token: string } | "none";
  /** Whether the session belongs to a project. */
  projectSession?: boolean;
  /**
   * The model a project chose, which a new session switches to instead of the program's
   * remembered one; the session says so when the agent no longer offers it.
   */
  model?: PreferredModel | null;
}

/**
 * The sentence for an agent that can't open an earlier session again.
 *
 * @param name - What the person calls the agent.
 */
export function cannotReopenSentence(name: string): string {
  return `${name} can't reopen past sessions. Start a new one.`;
}

const DEFAULT_DEPS: AgentSessionDeps = {
  openConnection: openAcpConnection,
  bridgeStatus: agentBridgeStatus,
  claudeRimServers: (cwd, port) => claudeCodeRimServers(cwd, port),
};

const INITIAL: AgentSessionSnapshot = {
  status: "starting",
  profileId: null,
  name: "",
  cwd: null,
  sessionId: null,
  title: null,
  agent: null,
  transcript: [],
  pendingPermissions: [],
  modes: [],
  currentModeId: null,
  configOptions: [],
  models: null,
  commands: [],
  rimTools: null,
  rimAgentId: null,
  ownRimConnectionsOff: null,
  claudeSettingsReadable: null,
  error: null,
  needsSignIn: false,
  retryPrompt: null,
  stderrTail: [],
  usage: null,
  usageReported: "unknown",
  planLimits: null,
  queued: [],
  background: [],
};

/** The config option category of the model, the one setting RIM remembers per agent. */
export const MODEL_CATEGORY = "model";

/**
 * The config option a remembered model applies to: the model option with `configId`, else the
 * first model option.
 *
 * @param configId - The option's id when it was chosen, or `null` for the older model list.
 */
function modelOption(
  options: readonly SessionConfigOption[],
  configId: string | null,
): SessionConfigOption | undefined {
  const models = options.filter((option) => option.category === MODEL_CATEGORY);
  return models.find((option) => option.id === configId) ?? models[0];
}

/**
 * The name of the model a session is set to now, as the agent lists it, from its model option or
 * the older model list; `null` when it reports none.
 */
export function sessionModelName(
  snapshot: Pick<AgentSessionSnapshot, "configOptions" | "models">,
): string | null {
  const option = modelOption(snapshot.configOptions, null);
  if (option) {
    const choices = option.groups.flatMap((group) => group.choices);
    const current = choices.find((choice) => choice.value === option.currentValue);
    return current ? modelChoiceLabel(current) || current.value : null;
  }
  if (snapshot.configOptions.length > 0 || !snapshot.models) return null;
  const { currentModelId, availableModels } = snapshot.models;
  const current = availableModels.find((model) => model.modelId === currentModelId);
  return current
    ? modelChoiceLabel({ ...current, value: current.modelId }) || current.modelId
    : null;
}

/** The models an agent offers, as its session settings list them. */
export interface OfferedModels {
  /** The id of the model config option, or `null` for the older model list. */
  configId: string | null;
  options: { value: string; name: string; description: string | null }[];
  /** The value the agent reports as current. */
  current: string | null;
}

/**
 * The models a session's settings offer, from its model config option or else the older model
 * list.
 *
 * @returns The models, or `null` when the agent offers none.
 */
export function offeredModels(
  settings: Pick<AgentSessionSnapshot, "configOptions" | "models">,
): OfferedModels | null {
  const option = modelOption(settings.configOptions, null);
  if (option) {
    const choices = option.groups.flatMap((group) => group.choices);
    return {
      configId: option.id,
      options: choices.map(({ value, name, description }) => ({ value, name, description })),
      current: option.currentValue,
    };
  }
  const { models } = settings;
  if (settings.configOptions.length > 0 || !models) return null;
  return {
    configId: null,
    options: models.availableModels.map(({ modelId, name, description }) => ({
      value: modelId,
      name,
      description,
    })),
    current: models.currentModelId,
  };
}

/**
 * The notice for a project's model the agent no longer offers.
 *
 * @param model - The model's value as the project kept it.
 * @param agent - What the person calls the agent.
 */
export function modelMissingSentence(model: string, agent: string): string {
  return `${model} isn't offered any more, so the session uses ${agent}'s default.`;
}

/** Whether `option` offers `value`. */
function offersValue(option: SessionConfigOption, value: string): boolean {
  return option.groups.some((group) => group.choices.some((choice) => choice.value === value));
}

/** Why a profile stored without its program's full path cannot start. */
export const ADD_AGAIN =
  "RIM can't tell which program to start. Remove this agent and add it again.";

/** The JSON-RPC code an agent answers `session/new` or a prompt with when it needs signing in. */
export const AUTH_REQUIRED = -32000;

/**
 * The sentence for an agent that needs the person to sign in first.
 *
 * @param name - What the person calls the agent.
 */
export function needsSignInSentence(name: string): string {
  return `${name} needs you to sign in first.`;
}

/**
 * Checks what a prompt would carry.
 *
 * @throws When `text` is blank, or `context` holds a block that is not text or a link.
 */
function checkPrompt(text: string, context?: PromptContext): void {
  if (text.trim() === "") throw new Error("Write something for the agent first.");
  const extra = context?.blocks ?? [];
  if (extra.some((block) => block.type !== "text" && block.type !== "resource_link")) {
    throw new Error("A prompt can only hold text and links.");
  }
}

/**
 * Joins queued messages into one prompt: their words separated by a blank line, and, when any
 * has context, the distinct chips joined with " · ", every block in order, and the first subject.
 */
export function combineQueued(entries: readonly QueuedPrompt[]): PromptParts {
  const text = entries.map((entry) => entry.text).join("\n\n");
  const contexts = entries.flatMap((entry) => (entry.context ? [entry.context] : []));
  if (contexts.length === 0) return { text };
  const label = [...new Set(contexts.map((context) => context.label))].join(" · ");
  const blocks = contexts.flatMap((context) => context.blocks);
  const subject = contexts.find((context) => context.subject !== undefined)?.subject;
  return { text, context: subject ? { label, blocks, subject } : { label, blocks } };
}

/** The JSON-RPC code an agent answers `session/load` with when it has no such session. */
export const RESOURCE_NOT_FOUND = -32002;

/**
 * The sentence for a session the agent no longer has, or never kept.
 *
 * @param name - What the person calls the agent.
 */
export function sessionGoneSentence(name: string): string {
  return `${name} has no record of this session: an agent keeps a session only once something was sent in it. Start a new session instead.`;
}

/** Whether the agent answered that it has no such session. */
export function isSessionGone(error: unknown): boolean {
  return error instanceof AcpRemoteError && error.code === RESOURCE_NOT_FOUND;
}

export function isAuthRequired(error: unknown): boolean {
  return error instanceof AcpRemoteError && error.code === AUTH_REQUIRED;
}

/** What the transcript says at the end of a cancelled turn. */
const STOPPED_NOTICE = "Stopped.";

/** What the transcript says of a turn that failed without a reason of its own. */
const TURN_FAILED = "The agent could not finish this turn.";

/** What a command the agent did not stop is answered with. */
const NOT_STOPPED = "The command did not stop.";

/** What the transcript says of a turn that ended early. */
const STOP_NOTICES: Partial<Record<StopReason, string>> = {
  max_tokens: "The agent reached its output limit for this turn.",
  max_turn_requests: "The agent reached its limit of requests for this turn.",
  refusal: "The agent refused to go on with this turn.",
};

/** How a prompt's turn, or the agent's own one, ended. */
type TurnEnd = "well" | "cancelled" | "failed";

interface Waiting {
  view: PendingPermission;
  resolve: (outcome: PermissionOutcome) => void;
}

/** A session with one agent program. */
export class AgentSession {
  private snapshot: AgentSessionSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly deps: AgentSessionDeps;
  private connection: AcpConnection | null = null;
  private client: AcpClient | null = null;
  private stopping = false;
  /** Set when the agent had no record of the session asked to reopen. */
  private gone = false;

  /** Whether reopening failed because the agent had no record of the session. */
  wasGone(): boolean {
    return this.gone;
  }
  private started = false;
  private nextItem = 0;
  private nextPermission = 0;
  private nextQueued = 0;
  /** Where the current turn starts in the transcript. */
  private turnStart = 0;
  /** Whether the last turn ended without being cancelled or failing. */
  private lastTurnEndedWell = false;
  /** How the agent is told to use the background, once it said that it reports what runs there. */
  private background: AgentBackground | null = null;
  /** Whether a prompt's turn runs. */
  private prompting = false;
  /** The ids of the turns the agent runs by itself now. */
  private readonly ownTurns = new Set<string>();
  /** The number of the current turn, or of the last one. */
  private turn = 0;
  /** Whether a part of the current turn was cancelled, and whether one was cancelled or failed. */
  private turnCancelled = false;
  private turnWentWrong = false;
  /** The turn each background task started in, or `null` for one started between turns. */
  private readonly taskTurns = new Map<string, number | null>();
  /** The ended commands the agent is to be told of once the session is idle. */
  private toTell: EndedCommand[] = [];
  private readonly waiting = new Map<string, Waiting>();

  constructor(deps: Partial<AgentSessionDeps> = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  /** The current snapshot. */
  getSnapshot(): AgentSessionSnapshot {
    return this.snapshot;
  }

  get status(): AgentSessionStatus {
    return this.snapshot.status;
  }

  get transcript(): readonly TranscriptItem[] {
    return this.snapshot.transcript;
  }

  get pendingPermissions(): readonly PendingPermission[] {
    return this.snapshot.pendingPermissions;
  }

  get modes(): readonly SessionMode[] {
    return this.snapshot.modes;
  }

  get currentModeId(): string | null {
    return this.snapshot.currentModeId;
  }

  get rimTools(): RimToolsState | null {
    return this.snapshot.rimTools;
  }

  /**
   * Hears every change of the snapshot.
   *
   * @returns A function that stops listening.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Starts the profile's program in `cwd`, introduces RIM and opens a session, with RIM's tools
   * when agents may connect and the agent can reach them. With `reopen`, opens that earlier
   * session again instead, as the agent replays it. Resolves once the session is `ready`, or
   * `failed` with the reason in `error`; it does not reject.
   */
  async start({
    profile,
    cwd,
    reopen,
    identity,
    projectSession = false,
    model = null,
  }: StartAgentSession): Promise<void> {
    if (this.started) throw new Error("This session has already started.");
    this.started = true;
    const reader =
      identity === "none" ? null : (identity ?? { agentId: profile.agentId, token: profile.token });
    this.change({
      status: "starting",
      profileId: profile.id,
      name: profile.name,
      cwd,
      rimAgentId: reader?.agentId ?? null,
    });
    const { resolvedProgram } = profile;
    try {
      if (resolvedProgram === null) throw new Error(ADD_AGAIN);
      const bridge = await this.deps.bridgeStatus().catch(() => null);
      const turnedOff =
        projectSession && profile.presetId === CLAUDE_CODE_PRESET
          ? await this.turnOffOwnRimConnections(cwd, bridge)
          : [];
      const connection = await this.deps.openConnection({
        program: resolvedProgram,
        args: profile.args,
        cwd,
      });
      this.connection = connection;
      const client = new AcpClient(connection, {
        onUpdate: (sessionId, update) => this.hear(sessionId, update),
        onPermission: (request) => this.ask(request),
      });
      this.client = client;
      connection.onEnd((end) => this.ended(end));
      if (this.stopping) return void (await connection.stop());
      const background = findPreset(profile.presetId)?.background ?? null;
      const hello = await client.initialize({ background: background !== null });
      this.change({ agent: hello });
      if (hello.backgroundTasks) this.background = background;
      const canHttp = hello.agentCapabilities.mcpCapabilities.http;
      const bridgeOn = bridge !== null && bridge.enabled && bridge.listening;
      const rimTools: RimToolsState = !canHttp
        ? "agent_cannot"
        : !bridgeOn
          ? "bridge_off"
          : reader === null
            ? "no_identity"
            : "available";
      const mcpServers: AcpHttpMcpServer[] =
        rimTools === "available" && bridge && reader
          ? [
              {
                type: "http",
                name: projectSession
                  ? projectServerName(turnedOff)
                  : profile.presetId === CLAUDE_CODE_PRESET
                    ? RIM_SERVER_NAME
                    : SESSION_SERVER_NAME,
                url: `http://127.0.0.1:${bridge.port}/mcp`,
                headers: [{ name: "Authorization", value: `Bearer ${reader.token}` }],
              },
            ]
          : [];
      const meta = {
        ...(turnedOff.length > 0
          ? { claudeCode: { options: { disallowedTools: [...turnedOff] } } }
          : {}),
        ...(this.background
          ? { jetbrains: { air: { customInstructions: this.background.instructions } } }
          : {}),
      };
      const setup = { cwd, mcpServers, ...(Object.keys(meta).length > 0 ? { meta } : {}) };
      let opened: OpenedSession;
      if (reopen === undefined) {
        opened = await client.newSession(setup);
      } else {
        if (!hello.agentCapabilities.loadSession)
          throw new Error(cannotReopenSentence(profile.name));
        // The id goes in first, so the replayed updates are heard as this session's.
        this.change({ sessionId: reopen });
        const settings = await client.loadSession(reopen, setup);
        opened = { sessionId: reopen, ...settings };
      }
      if (this.isOver()) return;
      this.change({ sessionId: opened.sessionId, rimTools, ...settingsOf(opened) });
      this.reportModels(profile.id);
      if (reopen === undefined && (model ?? profile.preferredModel)) {
        const wanted = (model ?? profile.preferredModel) as PreferredModel;
        await this.applyPreferredModel(client, opened.sessionId, wanted, model !== null, profile);
        if (this.isOver()) return;
      }
      this.change({ status: "ready" });
    } catch (error) {
      if (this.isOver()) return;
      if (isAuthRequired(error)) this.change({ needsSignIn: true });
      if (reopen !== undefined && isSessionGone(error)) {
        this.gone = true;
        this.fail(sessionGoneSentence(profile.name));
      } else {
        this.fail(this.startFailure(error, profile));
      }
      await this.connection?.stop().catch(() => {});
    }
  }

  /**
   * Sends what the person, or the lead of the session's team, wrote as the next prompt and waits
   * for the turn to end.
   *
   * @param text - The words of the person or the lead; nothing else they type becomes a prompt.
   * @param context - What the person attached to it, sent after their words.
   * @param fromLead - The name of the team's lead that sent it, when the lead did.
   * @returns Why the turn ended, or `null` when the run ended during it.
   */
  async prompt(
    text: string,
    context?: PromptContext,
    fromLead?: string,
  ): Promise<StopReason | null> {
    const { status, sessionId } = this.snapshot;
    const client = this.client;
    if (status !== "ready" || sessionId === null || client === null) {
      throw new Error("The agent can't take a prompt right now.");
    }
    checkPrompt(text, context);
    const item: TranscriptItem = {
      kind: "user",
      id: this.itemId(),
      text,
      ...(context ? { about: context.label } : {}),
      ...(fromLead !== undefined ? { fromLead } : {}),
    };
    return this.runPrompt(client, sessionId, [{ type: "text", text }, ...(context?.blocks ?? [])], {
      item,
      retryPrompt: context?.once ? null : context ? { text, context } : { text },
    });
  }

  /**
   * Keeps a message the person wrote while the agent works, to send when the turn ends.
   *
   * @param text - The person's words.
   * @param context - What the person attached to it.
   * @throws When no turn runs, or the message is one {@link AgentSession.prompt} would refuse.
   */
  enqueue(text: string, context?: PromptContext): void {
    const { status } = this.snapshot;
    if (status !== "working" && status !== "waiting") {
      throw new Error("The agent can't take a message right now.");
    }
    this.addQueued(text, context);
  }

  /**
   * Whether `text` can be sent into the running turn now: the agent takes such messages and
   * `text` is not one of its commands, which need a turn of their own.
   */
  canSteer(text: string): boolean {
    const { status, agent, commands } = this.snapshot;
    if ((status !== "working" && status !== "waiting") || agent?.steering !== true) return false;
    const trimmed = text.trim();
    if (!trimmed.startsWith("/")) return true;
    const name = trimmed.slice(1).split(/\s/u)[0];
    return !commands.some((command) => command.name === name);
  }

  /**
   * Sends what the person wrote into the running turn. When the agent does not take it, the
   * message goes to the end of the queue instead, which is sent at once if the turn has since
   * ended without being cancelled or failing.
   *
   * @param text - The person's words.
   * @param context - What the person attached to it, sent after their words.
   * @returns `queued` when it went to the queue, else `sent`.
   * @throws When {@link AgentSession.canSteer} refuses it, or {@link AgentSession.prompt} would
   *   refuse its content.
   */
  async steer(text: string, context?: PromptContext): Promise<"sent" | "queued"> {
    const { sessionId } = this.snapshot;
    const client = this.client;
    if (!this.canSteer(text) || sessionId === null || client === null) {
      throw new Error("The agent can't take a message right now.");
    }
    checkPrompt(text, context);
    const item: TranscriptItem = {
      kind: "user",
      id: this.itemId(),
      text,
      midTurn: true,
      ...(context ? { about: context.label } : {}),
    };
    this.change({ transcript: [...this.snapshot.transcript, item] });
    let outcome: SteerOutcome;
    try {
      outcome = await client.steer(sessionId, [{ type: "text", text }, ...(context?.blocks ?? [])]);
    } catch (error) {
      logger.warn(
        "[RIM:agents] a message was not sent into the turn",
        error instanceof AcpRemoteError ? error.code : "no answer",
      );
      outcome = "not_sent";
    }
    if (outcome === "sent" || this.isOver()) return "sent";
    const index = this.snapshot.transcript.findIndex((entry) => entry.id === item.id);
    if (index >= 0) {
      if (index < this.turnStart) this.turnStart -= 1;
      this.change({ transcript: this.snapshot.transcript.filter((entry) => entry.id !== item.id) });
    }
    this.addQueued(text, context);
    if (this.snapshot.status === "ready" && this.lastTurnEndedWell) this.sendQueuedNow();
    return "queued";
  }

  /**
   * Sends one queued message into the running turn, leaving the others queued.
   *
   * @param id - The queued message's id; nothing happens when it is no longer queued.
   * @throws When {@link AgentSession.canSteer} refuses it; it then stays queued.
   */
  async steerQueued(id: string): Promise<void> {
    const entry = this.snapshot.queued.find((item) => item.id === id);
    if (!entry) return;
    if (!this.canSteer(entry.text)) throw new Error("The agent can't take a message right now.");
    this.removeQueued(id);
    await this.steer(entry.text, entry.context);
  }

  /**
   * Drops a queued message.
   *
   * @returns The message, or `null` when it is no longer queued.
   */
  removeQueued(id: string): QueuedPrompt | null {
    const entry = this.snapshot.queued.find((item) => item.id === id);
    if (!entry) return null;
    this.change({ queued: this.snapshot.queued.filter((item) => item.id !== id) });
    this.tellOfEnded();
    return entry;
  }

  /**
   * Sends every queued message as one prompt, with `extra` added at the end first, and waits for
   * the turn to end. When the prompt is refused, the messages go back to the front of the queue.
   *
   * @param extra - One more message, sent after the queued ones.
   * @returns Why the turn ended, or `null` when the run ended during it.
   */
  async sendQueued(extra?: PromptParts): Promise<StopReason | null> {
    const { status, sessionId } = this.snapshot;
    if (status !== "ready" || sessionId === null || this.client === null) {
      throw new Error("The agent can't take a prompt right now.");
    }
    if (extra) this.addQueued(extra.text, extra.context);
    const entries = this.snapshot.queued;
    if (entries.length === 0) throw new Error("Nothing is queued.");
    this.change({ queued: [] });
    const { text, context } = combineQueued(entries);
    try {
      return await this.prompt(text, context);
    } catch (error) {
      if (!this.isOver()) this.change({ queued: [...entries, ...this.snapshot.queued] });
      throw error;
    }
  }

  /**
   * Cancels the turn that is running, the agent's own ones too; the permission requests waiting
   * are answered `cancelled`. Commands in the background go on.
   */
  async cancel(): Promise<void> {
    const { status, sessionId } = this.snapshot;
    const { client } = this;
    if ((status !== "working" && status !== "waiting") || sessionId === null || client === null) {
      return;
    }
    if (!this.isTurnRunning()) this.toTell = [];
    for (const waiting of this.waiting.values()) waiting.resolve({ outcome: "cancelled" });
    this.waiting.clear();
    this.syncPending();
    await Promise.all([
      this.prompting ? client.cancel(sessionId) : undefined,
      ...[...this.ownTurns].map((id) => this.stopOwnTurn(client, sessionId, id)),
    ]);
  }

  /**
   * Stops a background task of the session. It leaves the snapshot's `background` once the agent
   * says it has stopped.
   *
   * @param id - The task's id; nothing happens when it no longer runs or is being stopped.
   * @throws When the agent did not stop it.
   */
  async stopBackground(id: string): Promise<void> {
    const { sessionId } = this.snapshot;
    const task = this.backgroundTask(id);
    if (!task || task.stopping || sessionId === null || this.client === null) return;
    if (!task.canStop) throw new Error(NOT_STOPPED);
    this.patchTask(id, { stopping: true });
    const stopped = await this.askToStop(this.client, sessionId, id);
    if (!this.backgroundTask(id)) return;
    if (stopped) return this.endTask(id, "stopped");
    this.patchTask(id, { stopping: false });
    throw new Error(NOT_STOPPED);
  }

  /** Switches the session to one of the modes the agent offers. */
  async setMode(modeId: string): Promise<void> {
    const { sessionId, modes } = this.snapshot;
    if (sessionId === null || !this.client || this.isOver()) {
      throw new Error("The session is not open.");
    }
    if (!modes.some((mode) => mode.id === modeId)) throw new Error("The agent has no such mode.");
    await this.client.setMode(sessionId, modeId);
    if (!this.isOver()) this.change({ currentModeId: modeId });
  }

  /**
   * Sets one of the agent's `select` config options, between turns. The agent's answer replaces
   * every option, as the protocol has it.
   *
   * @param configId - The option's id.
   * @param value - One of its values.
   * @returns Whether the agent took it; when it did not, the session says why in the transcript.
   */
  async setConfigOption(configId: string, value: string): Promise<boolean> {
    const { sessionId, configOptions, status } = this.snapshot;
    const client = this.client;
    if (sessionId === null || client === null || status !== "ready") {
      throw new Error("The agent's settings can change only between turns.");
    }
    const option = configOptions.find((item) => item.id === configId);
    if (!option || !offersValue(option, value)) throw new Error("The agent has no such setting.");
    try {
      const next = await client.setConfigOption(sessionId, configId, value);
      if (this.isOver()) return false;
      this.change({
        configOptions: next ?? withValue(this.snapshot.configOptions, configId, value),
      });
      return true;
    } catch (error) {
      if (this.isOver()) return false;
      this.notice(
        "error",
        `${option.name} did not change: ${sentence(error, "the agent refused it.")}`,
      );
      return false;
    }
  }

  /**
   * Switches to a model of the agent's older model list, between turns.
   *
   * @returns Whether the agent took it; when it did not, the session says why in the transcript.
   */
  async setModel(modelId: string): Promise<boolean> {
    const { sessionId, models, status } = this.snapshot;
    const client = this.client;
    if (sessionId === null || client === null || status !== "ready") {
      throw new Error("The agent's settings can change only between turns.");
    }
    if (!models?.availableModels.some((model) => model.modelId === modelId)) {
      throw new Error("The agent has no such model.");
    }
    try {
      await client.setModel(sessionId, modelId);
      if (this.isOver() || !this.snapshot.models) return false;
      this.change({ models: { ...this.snapshot.models, currentModelId: modelId } });
      return true;
    } catch (error) {
      if (this.isOver()) return false;
      this.notice("error", `The model did not change: ${sentence(error, "the agent refused it.")}`);
      return false;
    }
  }

  /**
   * Answers a waiting permission request with one of its options, or `cancelled`.
   *
   * @param requestId - The request, as {@link PendingPermission.requestId} names it.
   */
  answerPermission(requestId: string, outcome: PermissionOutcome): void {
    const waiting = this.waiting.get(requestId);
    if (!waiting) throw new Error("That request no longer needs an answer.");
    if (
      outcome.outcome === "selected" &&
      !waiting.view.options.some((option) => option.optionId === outcome.optionId)
    ) {
      throw new Error("The agent did not offer that answer.");
    }
    this.waiting.delete(requestId);
    waiting.resolve(outcome);
    this.syncPending();
    this.goOn();
  }

  /** Stops the program. Resolves once it has ended. */
  async stop(): Promise<void> {
    if (this.isOver()) return;
    this.stopping = true;
    for (const waiting of this.waiting.values()) waiting.resolve({ outcome: "cancelled" });
    this.waiting.clear();
    this.syncPending();
    if (this.connection) await this.connection.stop();
    if (!this.isOver()) this.change({ status: "ended", ...this.nothingLeft() });
  }

  /**
   * Looks for Claude Code's own servers that point at RIM's bridge and notes them in the
   * snapshot.
   *
   * @param bridge - The bridge's status, or `null` when it could not be read.
   * @returns The rules that turn their tools off in this session; none when there are none.
   */
  private async turnOffOwnRimConnections(
    cwd: string,
    bridge: AgentBridgeStatus | null,
  ): Promise<string[]> {
    const found: ClaudeRimServers =
      bridge === null
        ? { names: [], readable: false }
        : await this.deps.claudeRimServers(cwd, bridge.port).catch(() => ({
            names: [],
            readable: false,
          }));
    const names = [...new Set(found.names)];
    this.change({ ownRimConnectionsOff: names, claudeSettingsReadable: found.readable });
    return [...new Set(names.map(serverToolsRule))];
  }

  private isOver(): boolean {
    return this.snapshot.status === "ended" || this.snapshot.status === "failed";
  }

  /** Whether a prompt's turn or one of the agent's own runs. */
  private isTurnRunning(): boolean {
    return this.prompting || this.ownTurns.size > 0;
  }

  /** The status that goes with what runs and waits now; one before or after the session's work stays. */
  private currentStatus(): AgentSessionStatus {
    const { status } = this.snapshot;
    if (status !== "ready" && status !== "working" && status !== "waiting") return status;
    if (this.waiting.size > 0) return "waiting";
    return this.isTurnRunning() ? "working" : "ready";
  }

  /** Starts a turn, unless one runs already, which then lasts until every part of it ended. */
  private beginTurn(): void {
    if (this.isTurnRunning()) return;
    this.turn += 1;
    this.turnStart = this.snapshot.transcript.length;
    this.lastTurnEndedWell = false;
    this.turnCancelled = false;
    this.turnWentWrong = false;
  }

  /**
   * Ends a prompt's part of the turn, or the agent's own one, which no longer counts as running.
   * Once no other part runs the turn is over, and what waited for its end follows.
   *
   * @param changes - What else the snapshot changes with it.
   */
  private endTurn(end: TurnEnd, changes: Partial<AgentSessionSnapshot> = {}): void {
    if (end === "cancelled") this.turnCancelled = true;
    if (end !== "well") this.turnWentWrong = true;
    if (this.isTurnRunning()) {
      this.change({ ...changes, status: this.currentStatus() });
      return;
    }
    if (this.turnCancelled) {
      this.cancelUnfinishedCalls();
      this.notice("info", STOPPED_NOTICE);
    }
    this.lastTurnEndedWell = !this.turnWentWrong;
    if (this.turnWentWrong) this.toTell = [];
    this.change({ ...changes, status: this.currentStatus() });
    if (this.lastTurnEndedWell) this.goOn();
  }

  /** In an idle session, sends the queue after a turn that ended well, or tells of ended commands. */
  private goOn(): void {
    if (this.snapshot.status !== "ready") return;
    if (this.snapshot.queued.length === 0) this.tellOfEnded();
    else if (this.lastTurnEndedWell) this.sendQueuedNow();
  }

  /** Sends a prompt and waits for its turn to end, as {@link AgentSession.prompt} says. */
  private async runPrompt(
    client: AcpClient,
    sessionId: string,
    blocks: ContentBlock[],
    {
      item,
      retryPrompt,
    }: {
      /** What the transcript shows of the prompt, or `null` for nothing. */
      item: UserItem | null;
      /** What is kept to send again when the agent needs signing in. */
      retryPrompt: RetryPrompt | null;
    },
  ): Promise<StopReason | null> {
    this.beginTurn();
    this.prompting = true;
    const { transcript } = this.snapshot;
    this.change({
      status: this.currentStatus(),
      transcript: item === null ? transcript : [...transcript, item],
    });
    try {
      const reason = await client.prompt(sessionId, blocks);
      if (this.isOver()) return null;
      if (reason !== "cancelled" && this.snapshot.usageReported === "unknown") {
        this.change({ usageReported: "no" });
      }
      const notice = STOP_NOTICES[reason];
      if (notice) this.notice("info", notice);
      this.prompting = false;
      this.endTurn(reason === "cancelled" ? "cancelled" : "well", {
        needsSignIn: false,
        retryPrompt: null,
      });
      return reason;
    } catch (error) {
      if (this.isOver()) return null;
      this.prompting = false;
      if (isAuthRequired(error)) {
        this.notice("error", needsSignInSentence(this.snapshot.name));
        this.endTurn("failed", { needsSignIn: true, retryPrompt });
        return null;
      }
      this.notice("error", sentence(error, TURN_FAILED));
      this.endTurn("failed");
      return null;
    }
  }

  /** Follows work the agent started apart from the prompt's turn: a turn of its own or a task. */
  private startTask({ id, name, taskType, canStop, toolCallId }: StartedTask): void {
    if (taskType === "turn") {
      if (this.ownTurns.has(id)) return;
      this.beginTurn();
      this.ownTurns.add(id);
      this.change({ status: this.currentStatus() });
      return;
    }
    if (this.backgroundTask(id)) return this.patchTask(id, { name, canStop });
    this.taskTurns.set(id, this.isTurnRunning() ? this.turn : null);
    const isCommand = taskType === "shell";
    const startedAt = Date.now();
    const task = { id, name, isCommand, toolCallId, startedAt, canStop, stopping: false };
    this.change({
      background: [...this.snapshot.background, task],
      transcript: this.withCallMark(toolCallId, "running"),
    });
  }

  /** Changes a running background task, and nothing when it is not one. */
  private patchTask(id: string, patch: TaskPatch & { stopping?: boolean }): void {
    const task = this.backgroundTask(id);
    if (!task) return;
    const next = { ...task, ...patch };
    if (next.toolCallId !== task.toolCallId) {
      this.change({ transcript: this.withCallMark(task.toolCallId, undefined) });
    }
    this.change({
      background: this.snapshot.background.map((item) => (item.id === id ? next : item)),
      transcript: this.withCallMark(next.toolCallId, "running"),
    });
  }

  /**
   * Ends one of the agent's own turns or background tasks. Of a task that was not stopped the
   * transcript says so, and an agent that does not go on by itself is told, unless the command
   * started in the turn running now, whose agent hears of its end.
   */
  private endTask(id: string, state: TaskEnd): void {
    if (this.ownTurns.delete(id)) {
      if (state === "failed") this.notice("error", TURN_FAILED);
      this.endTurn(state === "completed" ? "well" : state === "stopped" ? "cancelled" : "failed");
      return;
    }
    const task = this.backgroundTask(id);
    if (!task) return;
    const command = backgroundTaskText(task, this.snapshot.transcript);
    const sameTurn = this.isTurnRunning() && this.taskTurns.get(id) === this.turn;
    this.taskTurns.delete(id);
    this.change({
      background: this.snapshot.background.filter((item) => item.id !== id),
      transcript: this.withCallMark(task.toolCallId, state === "stopped" ? "stopped" : undefined),
    });
    if (state === "stopped") return;
    const failed = state === "failed";
    this.notice("info", endedNotice(command, task.isCommand, failed));
    if (!task.isCommand || sameTurn || this.background?.continues !== false) return;
    if (this.snapshot.needsSignIn) return;
    this.toTell.push({ command, failed });
    this.tellOfEnded();
  }

  /**
   * Tells the agent, in a prompt of RIM's own, of the commands that ended, once the session is
   * ready with nothing queued; until then they wait.
   */
  private tellOfEnded(): void {
    const { status, sessionId, queued } = this.snapshot;
    const { client, toTell } = this;
    if (toTell.length === 0 || status !== "ready" || queued.length > 0) return;
    if (sessionId === null || client === null) return;
    this.toTell = [];
    void this.runPrompt(client, sessionId, [{ type: "text", text: endedCommandsPrompt(toTell) }], {
      item: null,
      retryPrompt: null,
    });
  }

  /** Stops one of the agent's own turns; one the agent does not stop counts as ended all the same. */
  private async stopOwnTurn(client: AcpClient, sessionId: string, id: string): Promise<void> {
    await this.askToStop(client, sessionId, id);
    if (this.ownTurns.has(id)) this.endTask(id, "stopped");
  }

  /** Asks the agent to stop a task; returns whether it says it did, not when the request fails. */
  private async askToStop(client: AcpClient, sessionId: string, id: string): Promise<boolean> {
    try {
      return await client.stopBackgroundTask(sessionId, id);
    } catch (error) {
      logger.warn(
        "[RIM:agents] a background task was not stopped",
        error instanceof AcpRemoteError ? error.code : "no answer",
      );
      return false;
    }
  }

  /** The background task that runs under `id`, if any. */
  private backgroundTask(id: string): BackgroundTask | undefined {
    return this.snapshot.background.find((task) => task.id === id);
  }

  /** The transcript with the tool call `toolCallId` marked, or its mark taken away. */
  private withCallMark(
    toolCallId: string | null,
    mark: ToolCall["background"],
  ): readonly TranscriptItem[] {
    const { transcript } = this.snapshot;
    const marked = (item: TranscriptItem) =>
      item.kind === "tool_call" &&
      item.call.toolCallId === toolCallId &&
      item.call.background !== mark;
    if (!transcript.some(marked)) return transcript;
    return transcript.map((item) =>
      item.kind === "tool_call" && marked(item)
        ? { ...item, call: { ...item.call, background: mark } }
        : item,
    );
  }

  /** Forgets everything that runs or waits; returns what the snapshot of an ended session has of it. */
  private nothingLeft(): Partial<AgentSessionSnapshot> {
    this.waiting.clear();
    this.ownTurns.clear();
    this.taskTurns.clear();
    this.prompting = false;
    this.toTell = [];
    // The commands end with the program that started them.
    for (const task of this.snapshot.background) {
      this.change({ transcript: this.withCallMark(task.toolCallId, "stopped") });
    }
    return { pendingPermissions: [], queued: [], background: [] };
  }

  private change(changes: Partial<AgentSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...changes };
    for (const listener of [...this.listeners]) listener();
  }

  private itemId(): string {
    return `item-${this.nextItem++}`;
  }

  /** Adds a message to the end of the queue, after the checks {@link AgentSession.prompt} makes. */
  private addQueued(text: string, context?: PromptContext): void {
    checkPrompt(text, context);
    const id = `queued-${this.nextQueued++}`;
    const entry: QueuedPrompt = context ? { id, text, context } : { id, text };
    this.change({ queued: [...this.snapshot.queued, entry] });
  }

  /** Starts sending the queue without waiting for the turn; says so when it was not sent. */
  private sendQueuedNow(): void {
    void this.sendQueued().catch((error: unknown) => {
      logger.warn("[RIM:agents] the queued messages were not sent", error);
      if (!this.isOver()) this.notice("error", "Your queued message was not sent.");
    });
  }

  /** Adds a message the agent posted in RIM without asking the person to the transcript. */
  notePosted(post: { workspaceId: string; channelId: string; messageId: string }): void {
    const { workspaceId, channelId, messageId } = post;
    this.change({
      transcript: [
        ...this.snapshot.transcript,
        { kind: "rim_post", id: this.itemId(), workspaceId, channelId, messageId },
      ],
    });
  }

  private notice(tone: "info" | "error", text: string): void {
    this.change({
      transcript: [...this.snapshot.transcript, { kind: "notice", id: this.itemId(), tone, text }],
    });
  }

  private fail(error: string): void {
    this.change({ status: "failed", error, ...this.nothingLeft() });
  }

  private startFailure(error: unknown, profile: AgentProgramProfile): string {
    if (isAuthRequired(error)) return needsSignInSentence(profile.name);
    return sentence(error, "The agent could not be started.");
  }

  /** Tells the dependencies which models the opened session offers. */
  private reportModels(profileId: string): void {
    const { modelsOffered } = this.deps;
    if (!modelsOffered) return;
    const offered = offeredModels(this.snapshot);
    if (offered) modelsOffered(profileId, offered.configId, offered.options, offered.current);
  }

  /**
   * Sets the model the person chose last for this agent, or the project's, when the new session
   * offers it. When it does not, the agent's own default stays, and a project's model is said to
   * be missing; the agent refusing it is only logged.
   *
   * @param ofProject - Whether `preferred` is the project's model.
   */
  private async applyPreferredModel(
    client: AcpClient,
    sessionId: string,
    preferred: PreferredModel,
    ofProject: boolean,
    profile: AgentProgramProfile,
  ): Promise<void> {
    const { configOptions, models } = this.snapshot;
    const missing = () => {
      if (ofProject) this.notice("info", modelMissingSentence(preferred.value, profile.name));
    };
    try {
      const option = modelOption(configOptions, preferred.configId);
      if (option) {
        if (option.currentValue === preferred.value) return;
        if (!offersValue(option, preferred.value)) return missing();
        const next = await client.setConfigOption(sessionId, option.id, preferred.value);
        if (this.isOver()) return;
        this.change({
          configOptions: next ?? withValue(this.snapshot.configOptions, option.id, preferred.value),
        });
        return;
      }
      if (configOptions.length > 0 || !models) return missing();
      if (models.currentModelId === preferred.value) return;
      if (!models.availableModels.some((model) => model.modelId === preferred.value)) {
        return missing();
      }
      await client.setModel(sessionId, preferred.value);
      if (this.isOver() || !this.snapshot.models) return;
      this.change({ models: { ...this.snapshot.models, currentModelId: preferred.value } });
    } catch (error) {
      logger.warn("[RIM:agents] the agent did not take the remembered model", error);
    }
  }

  private ended(end: AcpRunEndedError): void {
    if (this.isOver()) return;
    const stderrTail = end.stderrTail;
    // The runner stops a run only when asked to or when the app quits: neither is a failure.
    if (this.stopping || end.reason === "stopped" || (end.reason === null && end.code === 0)) {
      this.change({ status: "ended", stderrTail, ...this.nothingLeft() });
      return;
    }
    this.change({ stderrTail });
    this.fail(end.message);
  }

  private hear(sessionId: string, update: SessionUpdate): void {
    if (sessionId !== this.snapshot.sessionId && this.snapshot.status !== "starting") return;
    switch (update.kind) {
      case "user_message_chunk":
        return this.appendChunk("user", update.content, update.messageId);
      case "agent_message_chunk":
        return this.appendChunk("agent_message", update.content, update.messageId);
      case "agent_thought_chunk":
        return this.appendChunk("thought", update.content, update.messageId);
      case "tool_call":
      case "tool_call_update":
        this.mergeCall(update.kind === "tool_call" ? update.toolCall : update.patch);
        return;
      case "plan":
        return this.setPlan(update.entries);
      case "available_commands_update":
        return this.change({ commands: update.commands });
      case "current_mode_update":
        if (this.snapshot.modes.some((mode) => mode.id === update.currentModeId)) {
          this.change({ currentModeId: update.currentModeId });
        }
        return;
      case "config_option_update":
        return this.change({ configOptions: update.configOptions });
      case "session_info_update":
        if (update.title !== null && update.title.trim() !== "") {
          this.change({ title: update.title });
        }
        return;
      case "usage_update":
        return this.change({
          usage: {
            used: update.used,
            size: update.size,
            cost: update.cost ?? this.snapshot.usage?.cost ?? null,
          },
          usageReported: "yes",
          planLimits: update.limits
            ? { ...this.snapshot.planLimits, ...update.limits }
            : this.snapshot.planLimits,
        });
      case "background_started":
        if (this.followsTasks()) this.startTask(update.task);
        return;
      case "background_changed":
        if (this.followsTasks()) this.patchTask(update.id, update.patch);
        return;
      case "background_ended":
        if (this.followsTasks()) this.endTask(update.id, update.state);
        return;
      case "unknown":
        return;
    }
  }

  /**
   * Whether the agent's background tasks are heard now: once the session is open, since an agent
   * that opens an earlier one replays tasks that no longer run.
   */
  private followsTasks(): boolean {
    return this.background !== null && this.snapshot.status !== "starting" && !this.isOver();
  }

  /**
   * Adds a chunk to the last message of the same kind and id, or starts a new message. Messages
   * sent while the turn ran don't split an agent's message that has an id, and one of an earlier
   * turn is never added to.
   */
  private appendChunk(
    kind: "user" | "agent_message" | "thought",
    content: ContentBlock,
    messageId: string | null,
  ): void {
    if (kind === "user") return this.appendPromptBlock(content, messageId);
    const transcript = [...this.snapshot.transcript];
    let at = transcript.length - 1;
    while (isMidTurn(transcript[at])) at -= 1;
    const last = transcript[at];
    const passed = at < transcript.length - 1;
    if (
      last &&
      at >= this.turnStart &&
      last.kind === kind &&
      last.messageId === messageId &&
      !(passed && !messageId)
    ) {
      transcript[at] = { ...last, content: joinContent(last.content, content) };
    } else {
      transcript.push({ kind, id: this.itemId(), messageId, content: [content] });
    }
    this.change({ transcript });
  }

  /**
   * Adds one block of a prompt the agent replays to the last prompt with the same message id, or
   * starts a new one. RIM's own context becomes the chip of the prompt before it, never text, and
   * the first one gives the ids the chip points at; any other block goes on a line of its own, as
   * a whole block of the prompt. A prompt RIM sent of its own becomes a notice.
   */
  private appendPromptBlock(content: ContentBlock, messageId: string | null): void {
    if (content.type === "text" && isEndedCommandsPrompt(content.text)) {
      return this.notice("info", toldOfEndNotice(this.snapshot.name));
    }
    const transcript = [...this.snapshot.transcript];
    const last = transcript[transcript.length - 1];
    const context = replayedContext(content);
    // RIM's context follows the words it was attached to, whatever id the agent gives the block.
    const current =
      last?.kind === "user" && (context !== null || (last.messageId ?? null) === messageId)
        ? last
        : null;
    const item: UserItem = current ?? {
      kind: "user",
      id: this.itemId(),
      text: "",
      ...(messageId !== null ? { messageId } : {}),
    };
    let next: UserItem;
    if (context !== null) {
      next = {
        ...item,
        about: chipOf(item.about, context.label),
        aboutReference: item.aboutReference ?? context.reference,
      };
    } else {
      const added = blockText(content);
      const text = item.text === "" || added === "" ? item.text + added : `${item.text}\n${added}`;
      next = { ...item, text };
    }
    if (current) transcript[transcript.length - 1] = next;
    else transcript.push(next);
    this.change({ transcript });
  }

  private mergeCall(patch: Partial<ToolCall> & { toolCallId: string }): ToolCall {
    const transcript = [...this.snapshot.transcript];
    const index = transcript.findIndex(
      (item) => item.kind === "tool_call" && item.call.toolCallId === patch.toolCallId,
    );
    const existing = index >= 0 ? transcript[index] : undefined;
    const call = mergeToolCall(existing?.kind === "tool_call" ? existing.call : undefined, patch);
    if (existing) transcript[index] = { kind: "tool_call", id: existing.id, call };
    else transcript.push({ kind: "tool_call", id: this.itemId(), call });
    const pendingPermissions = this.snapshot.pendingPermissions.map((pending) =>
      pending.toolCall.toolCallId === call.toolCallId ? { ...pending, toolCall: call } : pending,
    );
    this.change({ transcript, pendingPermissions });
    return call;
  }

  /** Replaces the plan of this turn, or adds one when the turn has none. */
  private setPlan(entries: PlanEntry[]): void {
    const transcript = [...this.snapshot.transcript];
    let index = -1;
    for (let i = transcript.length - 1; i >= this.turnStart; i--) {
      if (transcript[i]?.kind === "plan") {
        index = i;
        break;
      }
    }
    if (index >= 0) transcript[index] = { kind: "plan", id: transcript[index].id, entries };
    else transcript.push({ kind: "plan", id: this.itemId(), entries });
    this.change({ transcript });
  }

  /** Marks the turn's calls that had not finished as cancelled, but for ones in the background. */
  private cancelUnfinishedCalls(): void {
    const transcript = this.snapshot.transcript.map((item, index) =>
      index >= this.turnStart &&
      item.kind === "tool_call" &&
      item.call.background !== "running" &&
      (item.call.status === "pending" || item.call.status === "in_progress")
        ? { ...item, call: { ...item.call, status: "cancelled" as const } }
        : item,
    );
    this.change({ transcript });
  }

  /**
   * Puts the agent's permission request before the person, while a turn runs or something in the
   * background may ask; at any other time it is refused.
   */
  private ask(request: PermissionRequest): Promise<PermissionOutcome> {
    const { status, sessionId, background } = this.snapshot;
    const mayAsk =
      status === "working" || status === "waiting" || (status === "ready" && background.length > 0);
    if (request.sessionId !== sessionId || !mayAsk) {
      return Promise.resolve({ outcome: "cancelled" });
    }
    const toolCall = this.mergeCall(request.toolCall);
    const requestId = `permission-${this.nextPermission++}`;
    return new Promise<PermissionOutcome>((resolve) => {
      this.waiting.set(requestId, {
        view: { requestId, toolCall, options: request.options },
        resolve,
      });
      request.signal.addEventListener(
        "abort",
        () => {
          if (this.waiting.delete(requestId)) {
            resolve({ outcome: "cancelled" });
            this.syncPending();
            this.goOn();
          }
        },
        { once: true },
      );
      this.syncPending();
    });
  }

  /** Puts the waiting requests in the snapshot, and the status that goes with them. */
  private syncPending(): void {
    const pendingPermissions = [...this.waiting.values()].map((waiting) => {
      const item = this.snapshot.transcript.find(
        (entry) =>
          entry.kind === "tool_call" && entry.call.toolCallId === waiting.view.toolCall.toolCallId,
      );
      return item?.kind === "tool_call" ? { ...waiting.view, toolCall: item.call } : waiting.view;
    });
    this.change({ pendingPermissions, status: this.currentStatus() });
  }
}

/** The snapshot fields of what the agent said a session can be set to. */
function settingsOf(
  settings: SessionSettings,
): Pick<AgentSessionSnapshot, "modes" | "currentModeId" | "configOptions" | "models"> {
  return {
    modes: settings.modes?.availableModes ?? [],
    currentModeId: settings.modes?.currentModeId ?? null,
    configOptions: settings.configOptions ?? [],
    models: settings.models,
  };
}

/** `options` with the option `configId` set to `value`. */
function withValue(
  options: readonly SessionConfigOption[],
  configId: string,
  value: string,
): SessionConfigOption[] {
  return options.map((option) =>
    option.id === configId ? { ...option, currentValue: value } : option,
  );
}

/**
 * The chip of a replayed prompt: the one it has, unless that is only a generic one and `label`
 * names what the prompt was about.
 */
function chipOf(about: string | undefined, label: string): string {
  if (about === undefined) return label;
  return isGenericChip(about) && !isGenericChip(label) ? label : about;
}

/** Joins `added` to a message's content: text to the text before it, anything else after. */
function joinContent(content: ContentBlock[], added: ContentBlock): ContentBlock[] {
  const last = content[content.length - 1];
  if (last?.type === "text" && added.type === "text") {
    return [...content.slice(0, -1), { type: "text", text: last.text + added.text }];
  }
  return [...content, added];
}

/** The error's own sentence, or `fallback`. */
function sentence(error: unknown, fallback: string): string {
  return error instanceof Error && error.message !== "" ? error.message : fallback;
}
