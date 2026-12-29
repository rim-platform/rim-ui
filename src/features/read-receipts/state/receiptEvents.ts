import type { QueryClient } from "@tanstack/react-query";

import type { WorkspaceEvent } from "../../../core/events/types";
import { queryKeys } from "../../../core/query/keys";
import { useAuthStore } from "../../auth/state/useAuthStore";
import { advanceReceipt } from "../api/readReceipts";

type ReadReceiptAdvancedEvent = Extract<WorkspaceEvent, { type: "ReadReceiptAdvanced" }>;

/**
 * Someone read a direct conversation further: moves the viewer's own receipt when it was them on
 * another device, else the other member's. Nothing moves while the viewer is not known.
 */
export function handleReadReceiptAdvanced(
  qc: QueryClient,
  workspaceId: string,
  event: ReadReceiptAdvancedEvent,
): void {
  const viewer =
    useAuthStore.getState().session?.userId ?? qc.getQueryData<{ id: string }>(queryKeys.me)?.id;
  if (!viewer) return;
  const side = event.user_id === viewer ? "myReadUpTo" : "peerReadUpTo";
  advanceReceipt(qc, workspaceId, event.conversation_id, side, event.read_up_to);
}
