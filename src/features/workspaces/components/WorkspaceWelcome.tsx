import { useEffect, useState } from "react";

import { useAccountVault } from "../../../core/accountVault/accountVault";
import { readSealedItem, writeSealedItem } from "../../../core/accountVault/sealedStorage";
import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { Button } from "../../../shared/ui/Button";
import { usePostingRights } from "../../conversations/api/useChannelPosting";
import { useConversation } from "../../conversations/api/useConversation";
import { useHasPosted } from "../../messages/api/useHasPosted";
import { useIsDirectSpace } from "../../relay/state/useRelayStore";
import { useMyMembership } from "../api/useMyMembership";
import { useWorkspaceName } from "../hooks/useWorkspaceName";
import { isOwner } from "../role";

interface WorkspaceWelcomeProps {
  workspaceId: string | null;
  conversationId: string | null;
  hidden?: boolean;
}

/**
 * Introduces the workspace when someone new to it first opens one of its joined channels. Its
 * Owner, and anyone who has already posted there, does not see it.
 */
export function WorkspaceWelcome({ workspaceId, conversationId, hidden }: WorkspaceWelcomeProps) {
  const { account } = useAccountVault();
  const inDirectSpace = useIsDirectSpace(workspaceId);
  const name = useWorkspaceName(workspaceId);
  const { data: conversation } = useConversation(workspaceId, conversationId);
  const me = useMyMembership(workspaceId ?? undefined);

  if (
    !account ||
    !workspaceId ||
    !conversationId ||
    !name ||
    !me ||
    isOwner(me.memberRole) ||
    inDirectSpace ||
    conversation?.conversationType !== ConversationTypeEnum.CHANNEL ||
    !conversation.isMember ||
    conversation.isArchived
  ) {
    return null;
  }

  return (
    <FirstChannelWelcome
      key={JSON.stringify([account.endpoint, account.principalId, workspaceId, conversationId])}
      workspaceId={workspaceId}
      conversationId={conversationId}
      name={name}
      userId={me.userId}
      hidden={hidden}
    />
  );
}

function FirstChannelWelcome({
  workspaceId,
  conversationId,
  name,
  userId,
  hidden,
}: {
  workspaceId: string;
  conversationId: string;
  name: string;
  /** The viewer's user id on the workspace's own server. */
  userId: string;
  hidden?: boolean;
}) {
  const storageKey = `rim.workspaceWelcomeSeen:${workspaceId}`;
  const [visible, setVisible] = useState(() => readSealedItem(storageKey) === null);
  const hasPosted = useHasPosted(workspaceId, userId, visible && !hidden);
  const settled = visible && !hidden && hasPosted !== undefined;

  useEffect(() => {
    if (settled) writeSealedItem(storageKey, "1");
  }, [settled, storageKey]);

  if (!settled || hasPosted) return null;
  return (
    <section
      aria-label="Workspace welcome"
      className="mx-3 mt-3 flex shrink-0 items-start justify-between gap-3 rounded-lg border border-rim-line bg-rim-panel px-3 py-2"
    >
      <div className="min-w-0 break-words">
        <h2 className="text-sm font-medium text-rim-text">Welcome to {name}</h2>
        <WelcomeGuidance workspaceId={workspaceId} conversationId={conversationId} />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0"
        aria-label="Dismiss welcome"
        onClick={() => setVisible(false)}
      >
        Dismiss
      </Button>
    </section>
  );
}

function WelcomeGuidance({
  workspaceId,
  conversationId,
}: Pick<WorkspaceWelcomeProps, "workspaceId" | "conversationId">) {
  const { thread } = usePostingRights(workspaceId, conversationId);

  return (
    <p className="text-xs text-rim-text-muted">
      Choose Plugins in the top bar to discover tools for this workspace.
      {thread && " Reply to a message to join the conversation."}
    </p>
  );
}
