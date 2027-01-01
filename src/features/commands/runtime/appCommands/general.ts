import type { Pipeline } from "../../../pipelines/api/usePipelines";
import type { CommandDefinition, CommandResult } from "../../types";
import { graphqlErrorMessage } from "../../../../core/graphql/errors";
import { queryKeys } from "../../../../core/query/keys";
import { queryClient } from "../../../../core/query/queryClient";
import { logger } from "../../../../core/logger";
import { toast } from "../../../../shared/toast";
import { chooseWorkspace } from "../../../../shell/navigation/chooseWorkspace";
import { shownSessionKey, useShellStore } from "../../../../shell/state/useShellStore";
import { appWindow } from "../../../../shared/utils/appWindow";
import { activeWindowId } from "../../../../shared/utils/appWindows";
import { openSessionWindow } from "../../../agents/runtime/openSessionWindow";
import { mainChatView } from "../../../chat-view/mainChatView";
import { findCachedConversation } from "../../../conversations/api/useConversation";
import type { ConversationSummary } from "../../../conversations/types";
import { directPeerId } from "../../../conversations/utils";
import type { ServerMember } from "../../../workspaces/api/useServerMembers";
import { openDirectWithMember } from "../../../conversations/state/openDirect";
import { ConversationTypeEnum } from "../../../../core/graphql/generated/schema-types";
import { backUpHistoryNow } from "../../../history-archive/backUpNow";
import type { Macro } from "../../../macros/api/useMacros";
import { accountMacrosOn } from "../../../macros/api/useAccountMacros";
import { isMacroId } from "../../../macros/runtime/macroCommands";
import { readMacroMoves } from "../../../macros/runtime/macroMoves";
import { runLegacyMacro } from "../../../macros/runtime/runLegacyMacro";
import { runMacro } from "../../../macros/runtime/runMacro";
import { useAuthStore } from "../../../auth/state/useAuthStore";
import { togglePipeline } from "../../../pipelines/api/usePipelines";
import { useRelayStore } from "../../../relay/state/useRelayStore";
import {
  SETTINGS_SECTION_TABS,
  SETTINGS_TABS,
  settingsTabCommandId,
  type SettingsTab,
} from "../../../settings/settingsTabs";
import { canOpenChatWindow, openChatWindow } from "../../../windows/runtime/openChatWindow";
import { canOpenWindows } from "../../../windows/runtime/windowWords";
import { useSettingsSearchStore } from "../../../settings/state/useSettingsSearchStore";

import { openLogFolder } from "../../../updater/api/logFolderApi";
import { useUpdaterStore } from "../../../updater/state/useUpdaterStore";
import { useWorkspaceStore } from "../../../workspaces/state/useWorkspaceStore";
import { viewerIdIn } from "../../../workspaces/state/viewerId";
import { useAppDialogStore } from "../../state/useAppDialogStore";
import { useQuickAccessStore } from "../../state/useQuickAccessStore";
import {
  moderatesWorkspace,
  settingsTabOffered,
  updateReady,
  updaterAvailable,
} from "./generalAvailability";
import { DISCOVER_PLUGINS_COMMAND_ID, OPEN_IN_WINDOW_COMMAND_ID } from "./generalDefinitions";
import { showWorkspace, targetWorkspaceOf } from "./targetWorkspace";

export { GENERAL_ARGUMENT_PROMPTS, GENERAL_COMMANDS } from "./generalDefinitions";

/** A command this app runs itself, as the dispatcher calls it. */
type Handler = (
  args: Record<string, unknown> | undefined,
  commandContext: Record<string, unknown> | undefined,
) => void | CommandResult | Promise<void>;

function stringArg(args: Record<string, unknown> | undefined, ...names: string[]): string {
  for (const name of names) {
    const value = args?.[name];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function openSettings(tab: string): void {
  useShellStore.getState().setMainSurface({ kind: "settings", tab });
}

/** Runs `action` on the desktop window the person used last, or logs why it could not. */
async function onWindow(
  name: string,
  action: (window: import("@tauri-apps/api/window").Window) => Promise<void>,
): Promise<void> {
  try {
    const target = await appWindow(activeWindowId() ?? undefined);
    if (target) await action(target);
  } catch (error) {
    logger.warn(`[RIM:desktop] ${name} failed:`, error);
  }
}

async function checkForUpdates(): Promise<void> {
  if (!updaterAvailable()) {
    toast.info("Updates are checked in the desktop app.");
    return;
  }
  const store = useUpdaterStore.getState();
  if (!(await store.loadStatus())) {
    toast.info("Updates are not configured in this build");
    return;
  }
  const found = await store.checkNow();
  const { error, activity } = useUpdaterStore.getState();
  if (activity !== "idle") toast.info("An update is already being handled.");
  else if (error && !found) toast.error("The update check did not finish.", { description: error });
  else if (found)
    toast.info(`Version ${found.version} is available.`, {
      description: "Download it in Settings > About.",
    });
  else toast.success("You have the latest version.");
}

/** The name a DM's other person goes by in its workspace's cached member list, if known. */
function directPeerName(conversation: ConversationSummary): string | undefined {
  const peerId = directPeerId(conversation, viewerIdIn(conversation.serverId));
  const peer = queryClient
    .getQueryData<ServerMember[]>(queryKeys.serverMembers(conversation.serverId))
    ?.find((m) => m.userId === peerId);
  return peer?.displayName || peer?.username || undefined;
}

/**
 * Opens the keybind assigner on the context's conversation, which a conversation's menu names,
 * else on the open one; with neither, on the workspace. A `label` argument names the
 * conversation as the surface that ran it shows it.
 */
function assignKeybind(
  args: Record<string, unknown> | undefined,
  commandContext: Record<string, unknown> | undefined,
): void {
  const ctx = commandContext ?? {};
  const contextWorkspace = typeof ctx.workspaceId === "string" ? ctx.workspaceId : undefined;
  const contextConversation =
    typeof ctx.conversationId === "string" ? ctx.conversationId : undefined;
  const workspaceId = contextWorkspace ?? useWorkspaceStore.getState().workspaceId;
  const conversationId = contextWorkspace
    ? contextConversation
    : useShellStore.getState().selectedConversationId;
  if (!workspaceId) {
    toast.info("Open a workspace first.");
    return;
  }
  const conversation = conversationId
    ? findCachedConversation(queryClient, workspaceId, conversationId)
    : undefined;
  if (conversationId && conversation) {
    const dm = conversation.conversationType === ConversationTypeEnum.DIRECT;
    useQuickAccessStore.getState().open({
      kind: dm ? "dm" : "channel",
      conversationId: conversation.id,
      serverId: conversation.serverId,
      label:
        (typeof args?.label === "string" && args.label.trim() !== "" ? args.label : undefined) ||
        conversation.title ||
        (dm ? (directPeerName(conversation) ?? "Direct message") : "Conversation"),
    });
    return;
  }
  const label =
    queryClient.getQueryData<{ name?: string }>(queryKeys.server(workspaceId))?.name ??
    queryClient
      .getQueryData<{ id: string; name: string }[]>(queryKeys.myServers())
      ?.find((server) => server.id === workspaceId)?.name ??
    "Workspace";
  useQuickAccessStore.getState().open({ kind: "workspace", workspaceId, label });
}

/** Runs the workspace macro `macroId` of the open workspace. */
async function runWorkspaceMacro(macroId: string): Promise<void> {
  const workspaceId = useWorkspaceStore.getState().workspaceId;
  if (!workspaceId) {
    toast.info("Open a workspace first.");
    return;
  }
  const macro = queryClient
    .getQueryData<Macro[]>(queryKeys.macros(workspaceId))
    ?.find((m) => m.id === macroId);
  if (!macro) {
    toast.info("That macro is not in this workspace.");
    return;
  }
  const commands = queryClient.getQueryData<CommandDefinition[]>(
    queryKeys.commands("PALETTE", workspaceId),
  );
  await runLegacyMacro(macro, workspaceId, commands);
}

/**
 * Runs the macro `macroId` names: one of the person's macros (`user.<key>`), a workspace macro
 * that moved into them, or a workspace macro of the open workspace.
 */
async function runMacroById(macroId: string): Promise<void> {
  if (!accountMacrosOn()) {
    await runWorkspaceMacro(macroId);
    return;
  }
  if (isMacroId(macroId)) {
    await runMacro(macroId);
    return;
  }
  const userId = useAuthStore.getState().session?.userId;
  const moved = userId ? readMacroMoves(userId)[macroId] : undefined;
  if (moved) await runMacro(moved);
  else await runWorkspaceMacro(macroId);
}

async function togglePipelineById(pipelineId: string): Promise<void> {
  const workspaceId = useWorkspaceStore.getState().workspaceId;
  if (!workspaceId) {
    toast.info("Open a workspace first.");
    return;
  }
  const pipeline = queryClient
    .getQueryData<Pipeline[]>(queryKeys.pipelines(workspaceId))
    ?.find((p) => p.id === pipelineId);
  if (!pipeline) {
    toast.info("That pipeline is not in this workspace.");
    return;
  }
  try {
    await togglePipeline({ pipelineId, enabled: !pipeline.enabled });
    void queryClient.invalidateQueries({ queryKey: queryKeys.pipelines(workspaceId) });
    toast.success(`Pipeline "${pipeline.name}" turned ${pipeline.enabled ? "off" : "on"}`);
  } catch (err) {
    toast.error(graphqlErrorMessage(err, "Failed to toggle pipeline"));
  }
}

/**
 * Opens the Settings tab `tab` of the workspace the command acts in, opening that workspace
 * first, for its owners and moderators; tells anyone else it is theirs.
 */
function openIfModerator(
  tab: string,
  args: Record<string, unknown> | undefined,
  commandContext: Record<string, unknown> | undefined,
): void {
  const workspaceId = targetWorkspaceOf(args, commandContext);
  if (!workspaceId || !moderatesWorkspace(workspaceId)) {
    toast.info("This is for the owners and moderators of this workspace.");
    return;
  }
  showWorkspace(workspaceId);
  openSettings(tab);
}

/**
 * The Settings tab a tab command opens: Macros for Commands where the home server keeps the
 * person's macros as their own commands, else the tab itself.
 */
function settingsTabOpened(key: SettingsTab): SettingsTab {
  return key === "commands" && accountMacrosOn() ? "macros" : key;
}

const settingsTabHandlers: Record<string, Handler> = Object.fromEntries(
  [...SETTINGS_TABS, ...SETTINGS_SECTION_TABS].map((tab) => [
    settingsTabCommandId(tab.key),
    () => {
      const opened = settingsTabOpened(tab.key);
      if (!settingsTabOffered(opened)) {
        toast.info("That Settings page is not available here.");
        return;
      }
      openSettings(opened);
    },
  ]),
);

/** Opens the chat or the agent session the main window shows in a window of its own. */
function openInWindow(): void {
  if (!canOpenWindows()) {
    toast.info("Windows of their own open in the desktop app.");
    return;
  }
  if (activeWindowId() !== null) {
    toast.info("This is already in its own window.");
    return;
  }
  const shell = useShellStore.getState();
  const sessionKey = shownSessionKey(shell);
  const { workspaceId, conversationId } = mainChatView.getState();
  if (sessionKey !== null) openSessionWindow(sessionKey);
  else if (shell.mainSurface.kind !== "conversation" || !workspaceId || !conversationId) {
    toast.info("Open a conversation or an agent session first.");
  } else if (canOpenChatWindow(workspaceId, conversationId)) {
    openChatWindow(workspaceId, conversationId);
  } else toast.info("Accept the invitation first.");
}

/** What each of {@link GENERAL_COMMANDS} does, by command id. */
export const GENERAL_HANDLERS: Record<string, Handler> = {
  ...settingsTabHandlers,
  [DISCOVER_PLUGINS_COMMAND_ID]: () => useShellStore.getState().openPluginDiscovery(),
  "settings.find": () => {
    if (useShellStore.getState().mainSurface.kind !== "settings") {
      useShellStore.getState().setMainSurface({ kind: "settings" });
    }
    useSettingsSearchStore.getState().requestFocus();
  },
  "plugins.open_settings": () => openSettings("plugins"),
  "workspace.open_direct_messages": () => {
    const directSpaceId = useRelayStore.getState().info?.directSpaceId;
    if (!directSpaceId) {
      toast.info("Direct messages are not available here.");
      return;
    }
    chooseWorkspace(directSpaceId);
  },
  "workspace.add": () => useAppDialogStore.getState().open("addWorkspace"),
  "workspace.open_workspace_settings": (args, commandContext) =>
    openIfModerator("workspace", args, commandContext),
  "workspace.open_join_requests": (args, commandContext) =>
    openIfModerator("workspace-moderation", args, commandContext),
  [OPEN_IN_WINDOW_COMMAND_ID]: openInWindow,
  "people.set_status": () => useAppDialogStore.getState().open("status"),
  "people.view_profile": (args, commandContext) => {
    const userId = stringArg(args, "userId", "user_id");
    const workspaceId = targetWorkspaceOf(undefined, commandContext);
    if (userId) useAppDialogStore.getState().open("profile", userId, workspaceId);
  },
  "people.message": (args) => {
    const userId = stringArg(args, "userId", "user_id");
    if (userId) void openDirectWithMember(userId);
  },
  "app.sign_out": () => useAppDialogStore.getState().open("signOut"),
  "app.check_for_updates": () => checkForUpdates(),
  "app.restart_to_update": () => {
    if (!updateReady()) {
      toast.info("No update is downloaded yet.");
      return;
    }
    return useUpdaterStore.getState().restartToUpdate();
  },
  "app.open_log_folder": () =>
    openLogFolder().catch((error: unknown) => {
      toast.error("The log folder could not be opened", {
        description: error instanceof Error ? error.message : String(error),
      });
    }),
  "app.minimize_window": () => void onWindow("minimize", (w) => w.minimize()),
  "app.toggle_maximize_window": () => void onWindow("toggleMaximize", (w) => w.toggleMaximize()),
  "app.close_window": () => void onWindow("close", (w) => w.close()),
  "settings.assign_keybind": assignKeybind,
  "settings.back_up_history": () => backUpHistoryNow(),
  "app.run_macro": (args) => {
    const macroId = stringArg(args, "macroId", "macro_id");
    if (macroId) void runMacroById(macroId);
  },
  "app.toggle_pipeline": (args) => {
    const pipelineId = stringArg(args, "pipelineId", "pipeline_id");
    if (pipelineId) void togglePipelineById(pipelineId);
  },
};
