import { useState } from "react";

import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { Dialog } from "../../../shared/ui/Dialog";
import { Button } from "../../../shared/ui/Button";
import { LimitNote } from "../../limits/components/LimitNote";
import { useCreateServerMutation } from "../api/useCreateServer";
import { openFirstChannel } from "../api/openFirstChannel";
import {
  useWorkspaceCreationLimit,
  type WorkspaceCreationLimit,
} from "../hooks/useWorkspaceCreationLimit";
import { useWorkspaceStore } from "../state/useWorkspaceStore";

export function CreateWorkspaceDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const setWorkspaceId = useWorkspaceStore((s) => s.setWorkspaceId);
  const create = useCreateServerMutation();
  const { limit, blocked } = useWorkspaceCreationLimit();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || blocked) return;

    create.mutate(
      { name: name.trim() },
      {
        onSuccess: (data) => {
          setWorkspaceId(data.createServer.id);
          void openFirstChannel(data.createServer.id);
          onClose();
        },
      },
    );
  }

  return (
    <Dialog open title="New workspace" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-rim-text-faint">
            Name
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            placeholder="My Workspace"
            autoFocus
            className="w-full rounded-lg border border-rim-line bg-rim-void px-3 py-2.5 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40"
          />
        </label>

        <WorkspaceCreationNote limit={limit} blocked={blocked} />

        {create.error && (
          <p className="rounded-lg border border-rim-danger/20 bg-rim-danger/10 px-3 py-2 text-sm text-rim-danger">
            {graphqlErrorMessage(create.error, "Failed to create workspace")}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          disabled={!name.trim() || Boolean(blocked)}
          isLoading={create.isPending}
          className="w-full"
        >
          {create.isPending ? "Creating..." : "Create"}
        </Button>
      </form>
    </Dialog>
  );
}

/**
 * The workspace cap and, while creating one is refused for probation, why. Shared by both
 * create-workspace dialogs; a reached cap gives its own reason.
 */
export function WorkspaceCreationNote({ limit, blocked }: WorkspaceCreationLimit) {
  return (
    <>
      <LimitNote limit={limit} />
      {blocked && !limit?.full && (
        <p data-testid="workspace-creation-blocked" className="text-xs text-rim-warm">
          {blocked}
        </p>
      )}
    </>
  );
}
