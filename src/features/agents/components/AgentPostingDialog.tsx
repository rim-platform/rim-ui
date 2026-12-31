import { Dialog } from "../../../shared/ui/Dialog";
import { grantMayCover } from "../runtime/grants";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { postingWithin, readPosting } from "../runtime/posting";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { tickable, useGrantSources } from "./grantsPickerData";
import { PostingPicker, type PostingChoice } from "./PostingPicker";

/** Chooses where one agent of its own posts without asking, among the channels it can read. */
export function AgentPostingDialog({
  agent,
  onClose,
}: {
  agent: ConnectedAgent;
  onClose: () => void;
}) {
  const setPosting = useConnectedAgentsStore((s) => s.setPosting);
  const { servers, workspaces, lists } = useGrantSources();
  const grants = agent.grants ?? {};
  const failed = servers.isError || lists.some((list) => list.isError);
  const choices = workspaces.flatMap((workspace, index): PostingChoice[] =>
    tickable(lists[index]?.data)
      .filter((channel) => grantMayCover(grants, workspace.id, channel.id))
      .map((channel) => ({
        workspaceId: workspace.id,
        workspaceName: showInvisibleCharacters(workspace.name),
        channelId: channel.id,
        name: showInvisibleCharacters(channel.title ?? "channel"),
        isPrivate: channel.isPrivate,
      })),
  );
  return (
    <Dialog
      open
      title={`Where can ${showInvisibleCharacters(agent.name)} post without asking?`}
      maxWidth="max-w-lg"
      onClose={onClose}
    >
      {failed && (
        <p role="alert" className="mb-3 text-sm text-rim-danger">
          Could not load every channel it can read
        </p>
      )}
      <PostingPicker
        posting={postingWithin(readPosting(agent.posting), grants)}
        choices={choices}
        isPending={servers.isPending || lists.some((list) => list.isPending)}
        agentName={agent.name}
        onSave={(posting) => {
          setPosting(agent.id, posting);
          onClose();
        }}
        onCancel={onClose}
      />
    </Dialog>
  );
}
