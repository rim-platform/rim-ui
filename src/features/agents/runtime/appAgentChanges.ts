/** The agent changes wired to the app: its server, its confirmation dialog and its record. */

import { graphqlClient } from "../../../core/graphql/client";
import {
  CommandInitiator,
  CommandSensitivity,
  ServerFeatureState,
  type CommandContextInput,
  type CommandResult,
  type ConfirmationProofInput,
} from "../../../core/graphql/generated/schema-types";
import { logger } from "../../../core/logger";
import { queryKeys } from "../../../core/query/keys";
import { queryClient } from "../../../core/query/queryClient";
import { hostDialogOpen } from "../../../shared/ui/hostDialogs";
import {
  useConfirmationModalStore,
  type ConfirmationRequest,
} from "../../agent/state/confirmationModalStore";
import { EXECUTE_COMMAND_MUTATION } from "../../agent/tools/loader";
import { fetchConversation } from "../../conversations/api/useConversation";
import { desktopShowWindow } from "../../desktop-shell/api/desktopShell";
import { isDirectSpace } from "../../relay/state/useRelayStore";
import { COMMAND_RUN_ID, serverHasCapability } from "../../updater/api/serverCapabilities";
import { fetchServerInfo } from "../../updater/api/serverInfoApi";
import { createAgentChanges, createCooldown, type AgentConfirmation } from "./agentChanges";
import { connected, currentGrants, lookup, record, runId, workspaces } from "./appAgentReads";
import { postingOf } from "./appPosting";
import { createPostLimit } from "./posting";
import { tellUnaskedPost } from "./unaskedPosts";

const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/** Whether the server says agents' commands are off. The server still enforces it either way. */
export async function commandsOff(): Promise<boolean> {
  const info = await queryClient.fetchQuery({
    queryKey: queryKeys.serverInfo,
    queryFn: fetchServerInfo,
    staleTime: Infinity,
  });
  const state = info.features?.find((feature) => feature.key === "ai_commands")?.state;
  return state !== undefined && state !== ServerFeatureState.ENABLED;
}

/** The channel's title, falling back on its id. */
export async function channelName(workspaceId: string, channelId: string): Promise<string> {
  const conversation = await fetchConversation(queryClient, workspaceId, channelId);
  return conversation?.title ?? channelId;
}

/**
 * Ends the request when it expires. The dialog does this while it shows, but agents are answered
 * from the sign-in screen on, where it is not mounted.
 *
 * @returns Cancels the timer.
 */
function endAtExpiry({
  token,
  expiresAt,
}: Pick<AgentConfirmation, "token" | "expiresAt">): () => void {
  const delay = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(delay) || delay > MAX_TIMER_DELAY_MS) return () => undefined;
  const timer = setTimeout(
    () => {
      const { request, reject } = useConfirmationModalStore.getState();
      if (request?.token === token) reject();
    },
    Math.max(delay, 0),
  );
  return () => clearTimeout(timer);
}

/**
 * Shows an agent's request unless a confirmation is open, brings the window forward and
 * ends the request when it expires.
 *
 * @returns How the person answered, or "busy" at once when a confirmation is open.
 */
export async function askPerson(
  request: ConfirmationRequest,
): Promise<"approved" | "discarded" | "busy"> {
  const decision = useConfirmationModalStore.getState().openIfFree(request);
  if (decision === null) return "busy";
  desktopShowWindow().catch(() => {
    logger.warn("[RIM:agents] could not bring the window forward");
  });
  const stopTimer = endAtExpiry(request);
  const { approved } = await decision;
  stopTimer();
  return approved ? "approved" : "discarded";
}

function confirm(request: AgentConfirmation): Promise<"approved" | "discarded" | "busy"> {
  return askPerson({
    initiator: "agent",
    commandId: "chat.post_message",
    toolName: "send a message",
    args: {},
    sensitivity: CommandSensitivity.MUTATING,
    verb: null,
    token: request.token,
    argsHash: "",
    expiresAt: request.expiresAt,
    outsideAgent: {
      name: request.agentName,
      target: [
        { label: "Workspace", value: request.workspaceName },
        { label: "Channel", value: request.channelName },
      ],
      text: request.text,
    },
  });
}

/**
 * Runs a command on the server for an agent: initiator AGENT, with the agent's run when the
 * server keeps runs, and with the proof when the call re-sends a confirmed one.
 *
 * @returns The server's result.
 */
export async function executeAsAgent({
  commandId,
  args,
  commandContext,
  runId: run,
  proof,
}: {
  commandId: string;
  args: Record<string, unknown>;
  commandContext: CommandContextInput;
  runId: string;
  proof?: ConfirmationProofInput;
}): Promise<CommandResult> {
  // An older server refuses the whole call for a field it doesn't know.
  const withRun = await serverHasCapability(COMMAND_RUN_ID);
  const answer = await graphqlClient.request<{ executeCommand: CommandResult }>(
    EXECUTE_COMMAND_MUTATION,
    {
      input: {
        commandId,
        args,
        commandContext,
        initiator: CommandInitiator.AGENT,
        ...(withRun ? { runId: run } : {}),
        ...(proof ? { confirmation: proof } : {}),
      },
    },
  );
  return answer.executeCommand;
}

/** Whether a confirmation is open now. */
export function confirmationOpen(): boolean {
  return useConfirmationModalStore.getState().request !== null || hostDialogOpen();
}

/** The wait after a discard or an expiry, shared by everything that asks the person. */
export const agentCooldown = createCooldown(() => Date.now());

/** How often each agent posts without asking the person, since the app opened. */
const agentPostLimit = createPostLimit(() => Date.now());

/** The changes this app answers agents with. */
export const appAgentChanges = createAgentChanges({
  lookup,
  workspaces,
  isDirectSpace,
  connected,
  grants: currentGrants,
  posting: postingOf,
  postLimit: agentPostLimit,
  posted: tellUnaskedPost,
  channelName,
  busy: confirmationOpen,
  runId,
  commandsOff,
  post: ({ workspaceId, channelId, text, runId: run, proof }) =>
    executeAsAgent({
      commandId: "chat.post_message",
      args: { server_id: workspaceId, conversation_id: channelId, text },
      commandContext: { workspaceId, conversationId: channelId },
      runId: run,
      proof,
    }),
  confirm,
  record,
  cooldown: agentCooldown,
  now: () => Date.now(),
});
