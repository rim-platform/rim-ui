import type { QueryClient } from "@tanstack/react-query";

import type { RemovalNotice } from "./useRemovalNotices";
import { removalAccountKey, removalMessage, useRemovalNotices } from "./useRemovalNotices";
import { queryKeys } from "../../../core/query/keys";
import { toast } from "../../../shared/toast";
import { useShellStore } from "../../../shell/state/useShellStore";
import { closeChatWindows } from "../../windows/runtime/chatWindow";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { useMembersPanelStore } from "../../conversations/state/useMembersPanelStore";
import type { ServerMember } from "../api/useServerMembers";
import { parseEventRole } from "../role";
import { useMemberDirectoryStore } from "./useMemberDirectoryStore";
import { useTimeoutStore } from "./useTimeoutStore";
import { useWorkspaceStore } from "./useWorkspaceStore";
import { whenViewerKnown } from "./viewerId";

/**
 * Realtime handlers for workspace membership events, called from `useWorkspaceEvents`.
 */

/** The signed-in account's user id, as this server's events name it. */
function currentUserId(qc: QueryClient): string | undefined {
  return (
    useAuthStore.getState().session?.userId ?? qc.getQueryData<{ id: string }>(queryKeys.me)?.id
  );
}

interface CachedServer {
  id: string;
  name?: string;
}

interface CachedServerDetail {
  viewerRole: unknown;
}

/**
 * A member's role changed: refetch the member directory. For the viewer, patch and refetch
 * their own role (`Server.viewerRole`) so role-gated UI, the guest restrictions included,
 * re-evaluates at once, and refetch the lists whose contents depend on the role (a guest
 * sees only joined channels and fewer commands).
 */
export function handleMemberRoleChanged(
  qc: QueryClient,
  workspaceId: string,
  userId: string,
  roleName: string,
): void {
  qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
  whenViewerKnown(workspaceId, qc, (viewerId) => {
    if (userId !== viewerId) return;

    const role = parseEventRole(roleName);
    if (role) {
      qc.setQueryData<CachedServerDetail>(queryKeys.server(workspaceId), (old) =>
        old ? { ...old, viewerRole: role } : old,
      );
    }
    qc.invalidateQueries({ queryKey: queryKeys.server(workspaceId) });
    qc.invalidateQueries({ queryKey: queryKeys.channels(workspaceId) });
    qc.invalidateQueries({ queryKey: queryKeys.conversations(workspaceId) });
    qc.invalidateQueries({ queryKey: ["commands"] });
  });
}

/** Workspaces this client is leaving or deleting: the `MemberLeft` it sends needs no toast. */
const departing = new Set<string>();

/** Marks a workspace this client is about to leave or delete. */
export function expectDeparture(workspaceId: string): void {
  departing.add(workspaceId);
}

/** Whether this client is leaving or deleting `workspaceId`. */
export function isDeparting(workspaceId: string): boolean {
  return departing.has(workspaceId);
}

/** Unmarks a workspace whose leave or deletion failed. */
export function forgetDeparture(workspaceId: string): void {
  departing.delete(workspaceId);
}

/**
 * Drops a workspace the viewer is no longer in: removes it from `myServers`, closes the windows of
 * its chats and, when it is open, clears the selection (the workspace selector then opens the next
 * workspace, or the empty state). Safe to call again for the same workspace.
 */
export function leaveWorkspace(qc: QueryClient, workspaceId: string): void {
  qc.setQueryData<CachedServer[]>(queryKeys.myServers(), (old) =>
    old?.filter((server) => server.id !== workspaceId),
  );
  useShellStore.getState().forgetPlaceOutside((place) => place.workspaceId === workspaceId);
  closeChatWindows({ workspaceId });
  if (useWorkspaceStore.getState().workspaceId === workspaceId) {
    useMembersPanelStore.getState().setOpen(false);
    useMemberDirectoryStore.getState().setOpen(false);
    useShellStore.getState().setMainSurface({ kind: "conversation" });
    useShellStore.getState().setSelectedConversationId(null);
    useWorkspaceStore.getState().clearWorkspaceId();
  }
  qc.invalidateQueries({ queryKey: queryKeys.myServers() });
}

/**
 * A member left, was kicked or banned, or the workspace was deleted. For anyone else, refetch the
 * member directory. For the viewer, leave the workspace and say why with a toast, unless this
 * client is leaving or deleting it.
 */
export function handleMemberLeft(
  qc: QueryClient,
  workspaceId: string,
  userId: string,
  details?: { cause?: string | null; until?: string | null; reason?: string | null },
): void {
  if (userId !== currentUserId(qc)) {
    qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
    return;
  }

  const name = qc
    .getQueryData<CachedServer[]>(queryKeys.myServers())
    ?.find((s) => s.id === workspaceId)?.name;
  departWorkspace(qc, workspaceId, name, details);
}

/**
 * Drops `workspaceId` for the viewer and says why: nothing when this client is leaving or
 * deleting it, "You left <name>" for a leave on another device, the removal notice for a kick
 * or a ban, else "You were removed from <name>".
 */
export function departWorkspace(
  qc: QueryClient,
  workspaceId: string,
  name: string | undefined,
  details?: { cause?: string | null; until?: string | null; reason?: string | null },
): void {
  leaveWorkspace(qc, workspaceId);
  if (departing.delete(workspaceId)) return;
  if (details?.cause === "left") {
    toast.info(name ? `You left ${name}` : "You left this workspace");
    return;
  }
  if (details?.cause === "ban" || details?.cause === "kick") {
    const notice: RemovalNotice = {
      workspaceId,
      workspaceName: name,
      cause: details.cause,
      until: details.until,
      reason: details.reason,
    };
    const userId = currentUserId(qc);
    if (userId) useRemovalNotices.getState().add(removalAccountKey(userId), notice);
    toast.info(removalMessage(notice));
    return;
  }
  toast.info(name ? `You were removed from ${name}` : "You were removed from this workspace");
}

/** Refresh message authors in every cached view of a workspace. */
function invalidateAuthors(qc: QueryClient, workspaceId: string): void {
  const roots = new Set([
    "messages",
    "threadMessages",
    "searchMessages",
    "pinnedMessages",
    "lensMessages",
  ]);
  void qc.invalidateQueries({
    predicate: (query) => roots.has(String(query.queryKey[0])) && query.queryKey[1] === workspaceId,
  });
}

/** Refresh every view that embeds workspace author ban status. */
export function handleMemberBanChanged(qc: QueryClient, workspaceId: string): void {
  invalidateAuthors(qc, workspaceId);
  void qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
  void qc.invalidateQueries({ queryKey: queryKeys.serverBans(workspaceId) });
}

/**
 * A member's timeout was set or cleared: patch their entry in the member directory at once, so
 * the composer and the timeout markers follow without a reload, and refetch it. For the viewer,
 * also store the reason only they receive and drop a timeout noted from a refused write.
 */
export function handleMemberTimeoutChanged(
  qc: QueryClient,
  workspaceId: string,
  userId: string,
  until: string | null,
  reason?: string | null,
): void {
  qc.setQueryData<ServerMember[]>(queryKeys.serverMembers(workspaceId), (old) =>
    old?.map((m) => (m.userId === userId ? { ...m, timeoutUntil: until } : m)),
  );
  whenViewerKnown(workspaceId, qc, (viewerId) => {
    if (userId !== viewerId) return;
    if (until) qc.setQueryData(queryKeys.myTimeoutReason(workspaceId, until), reason ?? null);
    useTimeoutStore.getState().clearTimeout(workspaceId);
  });
  void qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
}

/** Refresh member pictures, embedded message authors and this account's other sessions. */
export function handleMemberProfileUpdated(
  qc: QueryClient,
  workspaceId: string,
  userId: string,
): void {
  invalidateAuthors(qc, workspaceId);
  void qc.invalidateQueries({ queryKey: queryKeys.serverMembers(workspaceId) });
  if (userId === currentUserId(qc)) void qc.invalidateQueries({ queryKey: queryKeys.me });
}
