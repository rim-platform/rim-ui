import { useWorkspaceEvents } from "../../core/events/useWorkspaceEvents";
import { useAuthStore } from "../../features/auth/state/useAuthStore";
import { useAllWorkspaceUnreadCounts } from "../../features/conversations/api/useAllWorkspaceUnreadCounts";
import { useMutedConversations } from "../../features/conversations/api/useMutedConversations";
import { useUnreadCounts } from "../../features/conversations/api/useUnreadCounts";
import { useE2eeRuntime, useWorkspaceEncryption } from "../../features/e2ee/runtime/e2eeRuntime";
import { useMessageCacheSync } from "../../features/messages/runtime/messageCacheSync";
import { useTypingEventHandler } from "../../features/messages/state/useTypingEventHandler";
import { usePluginEvents } from "../../features/plugins/runtime/pluginEventBus";
import { useWorkspacePresence } from "../../features/presence/api/useWorkspacePresence";
import { useHeartbeat } from "../../features/presence/runtime/useHeartbeat";
import { usePresenceEventHandler } from "../../features/presence/state/usePresenceEventHandler";
import { useLocalDirectSpaceId } from "../../features/relay/runtime/useDirectSpaceRuntime";
import { useStatusExpiration } from "../../features/settings/hooks/useStatusExpiration";
import { useWorkspaceAccessWatch } from "../../features/workspaces/hooks/useWorkspaceAccessWatch";
import { useLiveWorkspaces } from "../../features/workspaces/state/liveWorkspaces";

/**
 * Keeps the live workspaces up to date for every RIM window, whichever one the main window has
 * open, if any. Draws nothing.
 */
export function LiveWorkspacesRuntime() {
  const live = useLiveWorkspaces();
  return (
    <>
      <AccountRuntime live={live} />
      {live.map((id) => (
        <WorkspaceRuntime key={id} workspaceId={id} />
      ))}
    </>
  );
}

/** What runs once for the account, before the effects of any {@link WorkspaceRuntime}. */
function AccountRuntime({ live }: { live: readonly string[] }) {
  const directSpaceId = useLocalDirectSpaceId();
  const selfId = useAuthStore((s) => s.session?.userId ?? null);
  // The direct space's events arrive from sign-in, whether or not a window shows it.
  useWorkspaceEvents(directSpaceId ? [...new Set([...live, directSpaceId])] : live);
  useE2eeRuntime();
  useAllWorkspaceUnreadCounts(live);
  useWorkspaceAccessWatch();
  useHeartbeat(live, selfId);
  usePluginEvents();
  useStatusExpiration();
  usePresenceEventHandler();
  useTypingEventHandler();
  return null;
}

/** What runs for one live workspace. */
function WorkspaceRuntime({ workspaceId }: { workspaceId: string }) {
  useMessageCacheSync(workspaceId);
  useWorkspaceEncryption(workspaceId);
  useUnreadCounts(workspaceId);
  useMutedConversations(workspaceId);
  useWorkspacePresence(workspaceId);
  return null;
}
