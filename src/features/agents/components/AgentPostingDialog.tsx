import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { grantMayCover, hasGrantIn } from "../runtime/grants";
import { showInvisibleCharacters } from "../runtime/invisibleCharacters";
import { postingWithin, readPosting } from "../runtime/posting";
import { READS_NOTHING } from "../runtime/postingWords";
import { useConnectedAgentsStore, type ConnectedAgent } from "../state/useConnectedAgentsStore";
import { tickable, useGrantSources } from "./grantsPickerData";
import { PostingPicker, type PostingChoice } from "./PostingPicker";

/**
 * Chooses where one agent of its own posts without asking, among the channels it can read. For
 * an agent that can read nothing, it says so and offers to choose that first.
 *
 * @param onChooseReads - Closes this and opens choosing what the agent reads.
 */
export function AgentPostingDialog({
  agent,
  onChooseReads,
  onClose,
}: {
  agent: ConnectedAgent;
  onChooseReads: () => void;
  onClose: () => void;
}) {
  const setPosting = useConnectedAgentsStore((s) => s.setPosting);
  const { servers, workspaces, lists } = useGrantSources();
  const grants = agent.grants ?? {};
  const readsSomething = Object.keys(grants).some((id) => hasGrantIn(grants, id));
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
      {readsSomething ? (
        <>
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
        </>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-rim-text-muted">{READS_NOTHING}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={onChooseReads}>
              Choose what it reads
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
