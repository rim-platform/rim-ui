import { useEffect, useRef, useState } from "react";

import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { Button } from "../../../shared/ui/Button";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { useServerInfo } from "../../updater/hooks/useServerInfo";
import { useMyServerRole } from "../../workspaces/api/useMyServerRole";
import { useWorkspace } from "../../workspaces/api/useWorkspace";
import { useRenameWorkspaceMutation } from "../../workspaces/api/useWorkspaceMembership";
import { canRenameWorkspace } from "../../workspaces/workspaceActions";

interface WorkspaceNameSettingsProps {
  serverId: string | null;
}

/**
 * Settings → Workspace, owner only: the workspace's name, edited in place. Enter or Save stores
 * it, Escape puts the current name back. Hidden in the direct space and on a server without
 * renaming.
 */
export function WorkspaceNameSettings({ serverId }: WorkspaceNameSettingsProps) {
  const role = useMyServerRole(serverId ?? undefined);
  const inDirectSpace = useIsDirectSpace(serverId);
  const { info } = useServerInfo();
  const { data: workspace } = useWorkspace(serverId ?? undefined);
  const offered = canRenameWorkspace({
    role,
    inDirectSpace,
    isDefault: false,
    capabilities: info?.capabilities,
  });
  if (!serverId || !workspace || !offered) return null;

  return (
    <section className="space-y-3" aria-labelledby="workspace-name-heading">
      <h2
        data-settings-anchor="workspace.name"
        id="workspace-name-heading"
        className="text-base font-semibold text-rim-text"
      >
        Name
      </h2>
      <NameField serverId={serverId} name={workspace.name} />
    </section>
  );
}

/**
 * The name's input and Save button. Until it is edited the input follows the current `name`;
 * after a save it follows the stored name again.
 */
function NameField({ serverId, name }: { serverId: string; name: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);
  const rename = useRenameWorkspaceMutation();
  const value = draft ?? name;
  const trimmed = value.trim();
  const canSave = trimmed !== "" && trimmed !== name && !rename.isPending;

  function edit(next: string | null) {
    setDraft(next);
    setSaved(false);
    rename.reset();
  }

  function save() {
    if (!canSave) return;
    rename.mutate(
      { serverId, name: trimmed },
      {
        onSuccess: () => {
          const unchanged = latestDraft.current?.trim() === trimmed;
          if (unchanged) setDraft(null);
          setSaved(unchanged);
        },
      },
    );
  }

  return (
    <div className="rounded-lg border border-rim-line bg-rim-panel p-4">
      <form
        className="flex items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          type="text"
          aria-label="Workspace name"
          data-owns-escape={draft !== null ? "" : undefined}
          value={value}
          maxLength={128}
          onChange={(e) => edit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && draft !== null) {
              e.preventDefault();
              e.stopPropagation();
              edit(null);
            }
          }}
          className="min-w-0 flex-1 rounded-lg border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none transition placeholder:text-rim-text-faint focus:border-rim-accent/40"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={!canSave}>
          {rename.isPending ? "Saving…" : "Save"}
        </Button>
      </form>
      {rename.error ? (
        <p role="alert" className="mt-2 text-xs text-rim-danger">
          {graphqlErrorMessage(rename.error, "Could not rename the workspace")}
        </p>
      ) : saved ? (
        <p role="status" className="mt-2 text-xs text-rim-text-muted">
          Saved
        </p>
      ) : null}
    </div>
  );
}
