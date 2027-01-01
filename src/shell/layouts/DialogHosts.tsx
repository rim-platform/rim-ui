import { ConfirmCommandModal } from "../../features/agent/components/ConfirmCommandModal";
import { SendToCloudHost } from "../../features/agents/cloud/SendToCloudDialog";
import { AskAgentHost } from "../../features/agents/components/sessions/AskAgentDialogs";
import { StartAgentSessionDialogHost } from "../../features/agents/components/sessions/StartAgentSessionDialog";
import { AppCommandDialogs } from "../../features/commands/components/AppCommandDialogs";
import { CommandArgumentsDialog } from "../../features/commands/components/CommandArgumentsDialog";
import { ManageCommandHost } from "../../features/commands/components/ManageCommandHost";
import { ConversationActionConfirmHost } from "../../features/conversations/components/ConversationActionConfirmHost";
import { ConversationCommandHost } from "../../features/conversations/components/ConversationCommandHost";
import { PluginCommandConfirmDialog } from "../../features/plugins/components/PluginCommandConfirmDialog";
import { PluginSettingsDialogHost } from "../../features/plugins/components/PluginSettingsDialogHost";
import { NewProjectDialogHost } from "../../features/projects/components/NewProjectDialog";
import { ProjectMenuHost } from "../../features/projects/components/ProjectMenu";
import { BlockPersonDialog } from "../../features/relay/components/BlockPersonDialog";
import { WorkspaceActionDialogs } from "../../features/workspaces/components/WorkspaceActionDialogs";

/**
 * The dialogs that commands open from any RIM window, each while its store has one open. They
 * show whether or not the main window has a workspace open.
 */
export function DialogHosts() {
  return (
    <>
      <BlockPersonDialog />
      <ConfirmCommandModal />
      <PluginCommandConfirmDialog />
      <CommandArgumentsDialog />
      <StartAgentSessionDialogHost />
      <NewProjectDialogHost />
      <ProjectMenuHost />
      <AskAgentHost />
      <SendToCloudHost />
      <ConversationActionConfirmHost />
      <WorkspaceActionDialogs />
      <AppCommandDialogs />
      <PluginSettingsDialogHost />
      <ConversationCommandHost />
      <ManageCommandHost />
    </>
  );
}
