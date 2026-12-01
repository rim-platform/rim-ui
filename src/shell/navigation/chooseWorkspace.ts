import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { useShellStore, type MainSurface } from "../state/useShellStore";

/** Whether `surface` belongs to no workspace: Home, Unreads and the agent session pages. */
function belongsToNoWorkspace(surface: MainSurface): boolean {
  return (
    surface.kind === "home" ||
    surface.kind === "unreads" ||
    surface.kind === "agent-sessions" ||
    surface.kind === "agent-session"
  );
}

/**
 * Opens workspace `id` as chosen on the workspace rail: a workspace or the direct space. A page
 * that belongs to no workspace gives way to its conversations. Choosing the workspace already open
 * from any other page does too, keeping the conversation that was open there; on the
 * conversations themselves it opens the workspace afresh.
 *
 * @param id - The workspace or direct space chosen.
 */
export function chooseWorkspace(id: string): void {
  const workspaces = useWorkspaceStore.getState();
  const shell = useShellStore.getState();
  const onPage = shell.mainSurface.kind !== "conversation";
  const alreadyOpen = workspaces.workspaceId === id;
  if (!(alreadyOpen && onPage)) workspaces.setWorkspaceId(id);
  if (onPage && (alreadyOpen || belongsToNoWorkspace(shell.mainSurface))) {
    useShellStore.getState().setMainSurface({ kind: "conversation" });
  }
}
