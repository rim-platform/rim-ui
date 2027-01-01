import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { FORBIDDEN, graphqlErrorCode, NOT_FOUND } from "../../../core/graphql/errors";
import { queryKeys } from "../../../core/query/keys";
import { detectPlatform } from "../../../core/runtime/runtime";
import { requestConversation } from "../../conversations/api/useConversation";
import { useOfflineStore } from "../../offline/state/useOfflineStore";
import { useRelayStore } from "../../relay/state/useRelayStore";
import { useMyServers, type Server } from "../../workspaces/api/useMyServers";
import {
  doneReopening,
  forgetChatWindow,
  useChatWindowsStore,
  type ChatRef,
} from "../state/useChatWindowsStore";
import { openSmallWindow } from "./smallWindows";

/**
 * Whether this account still has a workspace.
 *
 * @returns `null` while that is not known: it is not on this server, and the relay, which knows
 *   those on other servers, has not answered.
 */
function hasWorkspace(servers: readonly Server[], workspaceId: string): boolean | null {
  if (servers.some((server) => server.id === workspaceId)) return true;
  const { status, info, spaces } = useRelayStore.getState();
  if (status !== "ready") return null;
  return info?.directSpaceId === workspaceId || spaces[workspaceId] !== undefined;
}

/** Whether the server says a chat does not exist, or not for this account. */
async function isGone(qc: QueryClient, { workspaceId, conversationId }: ChatRef): Promise<boolean> {
  try {
    const found = await requestConversation(workspaceId, conversationId);
    qc.setQueryData(queryKeys.conversation(workspaceId, conversationId), found);
    return false;
  } catch (error) {
    const code = graphqlErrorCode(error);
    return code === NOT_FOUND || code === FORBIDDEN;
  }
}

/** Opens the windows that wait to, one by one, and drops those of chats that are gone. */
async function reopen(
  qc: QueryClient,
  servers: readonly Server[],
  stopped: () => boolean,
): Promise<void> {
  for (const entry of useChatWindowsStore.getState().waiting) {
    const { workspaceId, conversationId, width, height } = entry;
    const has = hasWorkspace(servers, workspaceId);
    if (has === null) continue;
    const gone = !has || (await isGone(qc, entry));
    if (stopped()) return;
    if (!useChatWindowsStore.getState().waiting.includes(entry)) continue;
    if (gone) {
      forgetChatWindow(entry);
      continue;
    }
    openSmallWindow(
      { kind: "chat", workspaceId, conversationId },
      { size: { width, height }, focus: false },
    );
    doneReopening(entry);
  }
}

/**
 * Opens the chat windows that were open when RIM stopped, once after each unlock, without taking
 * focus. It starts when the account's workspaces are known. A window the system refuses stays on
 * the list for the next start.
 */
export function useReopenChatWindows(): void {
  const qc = useQueryClient();
  const waiting = useChatWindowsStore((s) => s.waiting.length > 0);
  const wanted = waiting && detectPlatform() === "desktop";
  const { data: servers } = useMyServers(wanted);
  const relay = useRelayStore((s) => s.status);
  const offline = useOfflineStore((s) => s.offline);
  const known = relay !== "pending" || offline;

  useEffect(() => {
    if (!wanted || !servers || !known) return;
    let stopped = false;
    void reopen(qc, servers, () => stopped);
    return () => {
      stopped = true;
    };
  }, [qc, wanted, servers, known, relay]);
}
