import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { gql } from "graphql-request";

import { graphqlClient } from "../../../core/graphql/client";
import type {
  MutationAcceptConversationInviteArgs,
  MutationDeclineConversationInviteArgs,
} from "../../../core/graphql/generated/schema-types";
import { logger } from "../../../core/logger";
import { queryKeys } from "../../../core/query/keys";
import { CONVERSATION_FIELDS } from "../../../graphql/fragments/conversation";
import { useShellStore } from "../../../shell/state/useShellStore";
import { closeChatWindows } from "../../windows/runtime/chatWindow";
import { refreshGroups } from "../../e2ee/runtime/groups";
import { e2eeSession } from "../../e2ee/runtime/session";
import { useViewerIdentity } from "../../workspaces/state/viewerId";
import { clearLeaving, markLeaving } from "../state/pendingLeaves";
import { useMembersPanelStore } from "../state/useMembersPanelStore";
import type { ConversationSummary, ConversationSummaryPage } from "../types";
import { isInvited } from "../utils";
import { invalidateConversationQueries } from "./useChannelMembership";
import { inboxQueryOptions } from "./useInboxConversations";

const ACCEPT_CONVERSATION_INVITE = gql`
  mutation AcceptConversationInvite($serverId: ID!, $conversationId: ID!) {
    acceptConversationInvite(serverId: $serverId, conversationId: $conversationId) {
      ...ConversationFields
    }
  }
  ${CONVERSATION_FIELDS}
`;

const DECLINE_CONVERSATION_INVITE = gql`
  mutation DeclineConversationInvite($serverId: ID!, $conversationId: ID!) {
    declineConversationInvite(serverId: $serverId, conversationId: $conversationId)
  }
`;

/** Whether the viewer is only invited to a conversation, and whether that is known yet. */
export interface InvitationState {
  /** The conversation as the inbox lists it, when the viewer holds an invitation to it. */
  invitation: ConversationSummary | null;
  /**
   * The inbox answered (or failed), and the viewer's id in the workspace is looked up: until then
   * nobody knows whether this is an invitation.
   */
  known: boolean;
}

/**
 * Whether the viewer holds an invitation to the conversation, from the inbox: the server answers
 * `conversation` and `messages` with `FORBIDDEN` for an invited viewer, so callers wait for
 * `known` before asking for either. Loads the inbox only when nothing has yet.
 */
export function useInvitation(
  workspaceId: string | null | undefined,
  conversationId: string | null | undefined,
): InvitationState {
  const { viewerId, isLoading: viewerLoading } = useViewerIdentity(workspaceId);
  const { data, isPending } = useQuery({
    ...inboxQueryOptions(workspaceId ?? undefined),
    refetchOnMount: false,
    select: (page: ConversationSummaryPage) =>
      page.items.find((c) => c.id === conversationId && isInvited(c, viewerId)) ?? null,
  });
  return { invitation: data ?? null, known: !isPending && !viewerLoading };
}

/** Replace or drop one conversation in the inbox list. */
function patchInbox(
  qc: QueryClient,
  workspaceId: string,
  conversationId: string,
  next: ConversationSummary | null,
) {
  qc.setQueryData<ConversationSummaryPage>(queryKeys.conversations(workspaceId), (old) => {
    if (!old) return old;
    const items = next
      ? old.items.map((c) => (c.id === conversationId ? next : c))
      : old.items.filter((c) => c.id !== conversationId);
    return { ...old, items };
  });
}

/**
 * Drop an invitation that is gone (declined, expired, withdrawn) from the inbox and, when it is
 * open, close it: the conversation list then opens its first conversation.
 */
export function leaveInvitation(qc: QueryClient, workspaceId: string, conversationId: string) {
  const shell = useShellStore.getState();
  shell.forgetPlaceOutside((place) => place.conversationId === conversationId);
  closeChatWindows({ workspaceId, conversationId });
  if (shell.selectedConversationId === conversationId) {
    useMembersPanelStore.getState().setOpen(false);
    shell.setSelectedConversationId(null);
  }
  patchInbox(qc, workspaceId, conversationId, null);
}

/**
 * Accept an invitation: the viewer becomes a member, the conversation loads like any other, and
 * this device's view of the group is read again while a member's device adds it.
 */
export async function acceptConversationInvite(
  qc: QueryClient,
  vars: MutationAcceptConversationInviteArgs,
): Promise<ConversationSummary> {
  const res = await graphqlClient.request<{ acceptConversationInvite: ConversationSummary }>(
    ACCEPT_CONVERSATION_INVITE,
    vars,
  );
  const conversation = res.acceptConversationInvite;
  qc.setQueryData(queryKeys.conversation(vars.serverId, vars.conversationId), conversation);
  patchInbox(qc, vars.serverId, vars.conversationId, conversation);
  invalidateConversationQueries(qc, vars.serverId, vars.conversationId);
  void e2eeSession()
    .then((session) =>
      session ? refreshGroups(session, vars.serverId, [vars.conversationId]) : null,
    )
    .catch((err: unknown) => logger.warn("[RIM:e2ee] group status after joining:", err));
  return conversation;
}

/** {@link acceptConversationInvite} as a mutation. */
export function useAcceptConversationInviteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: MutationAcceptConversationInviteArgs) => acceptConversationInvite(qc, vars),
  });
}

/**
 * Decline an invitation: the conversation leaves the inbox. The server tells the viewer they
 * left it, which is no news to them, so the removal toast stays quiet.
 */
export async function declineConversationInvite(
  qc: QueryClient,
  vars: MutationDeclineConversationInviteArgs,
): Promise<boolean> {
  markLeaving(vars.conversationId);
  try {
    const res = await graphqlClient.request<{ declineConversationInvite: boolean }>(
      DECLINE_CONVERSATION_INVITE,
      vars,
    );
    leaveInvitation(qc, vars.serverId, vars.conversationId);
    return res.declineConversationInvite;
  } finally {
    clearLeaving(vars.conversationId);
    invalidateConversationQueries(qc, vars.serverId, vars.conversationId);
  }
}

/** {@link declineConversationInvite} as a mutation. */
export function useDeclineConversationInviteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: MutationDeclineConversationInviteArgs) =>
      declineConversationInvite(qc, vars),
  });
}
