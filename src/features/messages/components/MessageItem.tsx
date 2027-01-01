import { memo, useCallback, useMemo } from "react";

import { cn } from "../../../shared/ui/cn";
import { useClockFormatStore } from "../../../shared/state/useClockFormatStore";
import { areMessageItemPropsEqual } from "./message-item/areMessageItemPropsEqual";
import { formatShortTime } from "./message-item/formatShortTime";
import {
  MessageLinkPreviews,
  MessageReplyButton,
  MessageThreadButton,
  MessageThreadSummary,
} from "./message-item/MessageAnnotations";
import { MessageAttachments } from "./message-item/MessageAttachments";
import { EncryptedAttachments } from "../../e2ee/components/EncryptedAttachments";
import { DeletedMessageText, MessageContent, MessageText } from "./message-item/MessageBody";
import { AgentMark } from "./message-item/AgentMark";
import { EditedMark } from "./message-item/EditedMark";
import { FlaggedCover } from "./message-item/FlaggedCover";
import { FoldableText } from "./message-item/FoldableText";
import { MessageEditForm } from "./message-item/MessageEditForm";
import { BotBadge } from "../../workspaces/components/MemberBadges";
import { MessageAvatar, MessageHeader } from "./message-item/MessageHeader";
import { MessageReactions } from "./message-item/MessageReactions";
import { MessageTicks } from "./message-item/MessageTicks";
import { ReplyQuote } from "./message-item/ReplyQuote";
import type { MessageTextVariant } from "./message-item/MessageBody";
import { MessagePostedVia } from "../../../core/graphql/generated/schema-types";
import type { MessageItemProps } from "./message-item/types";

export type {
  MessageAuthorView,
  MessageItemHandlers,
  MessageItemMessage,
  MessageItemProps,
  MessageMembers,
  MessageViewModel,
} from "./message-item/types";

/**
 * One timeline row. Layout only: every piece (header, body, edit form,
 * attachments, reactions, hover actions) is its own memoized component under
 * `message-item/`. Takes a plain view model plus a shared, stable handlers
 * object; see `areMessageItemPropsEqual` for the memo contract.
 */
export const MessageItem = memo(function MessageItem({
  view,
  handlers,
  members,
}: MessageItemProps) {
  const {
    message,
    author,
    replyTo,
    ticks,
    isSelected,
    isHighlighted,
    isDeleteConfirming,
    isEditing = false,
    editError,
    isGrouped = false,
    isFirstInGroup = true,
    displayDensity = "comfortable",
    inThreadPane = false,
  } = view;
  useClockFormatStore((s) => s.clockFormat);
  const {
    onContextMenu,
    bindContextMenu,
    onOpenThread,
    onToggleReaction,
    canAddReaction = true,
    canStartThread = true,
    onReply,
    onSaveEdit,
    onCancelEdit,
    bindUserContextMenu,
    onMentionContextMenu,
    canModerate = false,
    onClearFlag,
  } = handlers;

  const isDeleted = message.isDeleted === true;
  const postedByAgent = message.postedVia === MessagePostedVia.AGENT && !isDeleted;
  const agentMark = postedByAgent ? <AgentMark name={author.name} className="shrink-0" /> : null;
  const encrypted = Boolean(message.e2ee || message.encryption);
  // Decrypted but breaking a rule: never show what it says.
  const unverifiable = message.e2ee?.status === "invalid";
  const isUltraCompact = displayDensity === "ultra-compact";
  const isCompact = displayDensity === "compact";
  const hideAvatar = isUltraCompact || (isGrouped && !isFirstInGroup);
  const hideAuthorLine = isGrouped && !isFirstInGroup;
  const hasAttachments = (message.attachments?.length ?? 0) > 0;
  const hasReactions = message.reactions?.some((r) => r.count > 0) ?? false;
  // The text, attachments and link previews of a flagged message stay covered until shown.
  const isCovered = message.flagged === true && !isDeleted && !isEditing;

  const messageId = message.id;
  const messageText = message.text ?? "";
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (!isDeleted) onContextMenu?.(e, messageId, messageText);
    },
    [isDeleted, onContextMenu, messageId, messageText],
  );
  const longPressProps = useMemo(() => {
    if (isDeleted || !bindContextMenu) return undefined;
    const { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel } = bindContextMenu(
      messageId,
      messageText,
    );
    return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel };
  }, [isDeleted, bindContextMenu, messageId, messageText]);

  const textProps = (variant: MessageTextVariant) => ({
    text: unverifiable ? `*A message from ${author.name} could not be verified*` : message.text,
    hasAttachments,
    variant,
    memberDisplayMap: members?.displayMap,
    resolveMember: members?.resolve,
    onMentionContextMenu,
    workspaceId: message.serverId,
  });

  const media = (
    <>
      {hasAttachments &&
        (message.e2ee && message.serverId && message.conversationId ? (
          <EncryptedAttachments
            messageId={messageId}
            serverId={message.serverId}
            conversationId={message.conversationId}
            attachments={message.attachments ?? []}
            hasText={!!message.text}
          />
        ) : (
          <MessageAttachments
            attachments={message.attachments ?? []}
            hasText={!!message.text}
            serverId={message.serverId}
          />
        ))}
      <MessageLinkPreviews previews={message.linkPreviews} />
    </>
  );
  const reactions = hasReactions ? (
    <MessageReactions
      messageId={messageId}
      serverId={message.serverId}
      reactions={message.reactions}
      onToggleReaction={onToggleReaction}
      canAddReaction={canAddReaction}
      resolveMember={members?.resolve}
    />
  ) : null;
  // `text` with the media under it, behind the cover when the message is flagged.
  const covered = (text: React.ReactNode) =>
    isCovered ? (
      <FlaggedCover messageId={messageId} canModerate={canModerate} onClearFlag={onClearFlag}>
        {text}
        {media}
      </FlaggedCover>
    ) : (
      text
    );

  const replyQuote =
    replyTo && !isDeleted ? <ReplyQuote quote={replyTo} onJump={handlers.onJumpToMessage} /> : null;

  const replyButton =
    onReply && !isDeleted && !inThreadPane && !message.threadId ? (
      <MessageReplyButton messageId={messageId} onReply={onReply} />
    ) : null;
  // An existing thread stays openable where the viewer may not reply: the pane says so.
  const threadButton =
    !isDeleted && !message.threadId && !inThreadPane && (message.rootThreadId || canStartThread) ? (
      <MessageThreadButton messageId={messageId} onOpenThread={onOpenThread} />
    ) : null;
  const threadSummary =
    !isDeleted && message.rootThreadId && !inThreadPane ? (
      <MessageThreadSummary
        messageId={messageId}
        workspaceId={message.serverId}
        conversationId={message.conversationId}
        onOpenThread={onOpenThread}
      />
    ) : null;
  // Without reactions there is no row under the text, so the add button joins the hover actions.
  const addReactionAction =
    !hasReactions && canAddReaction && !isDeleted ? (
      <MessageReactions
        messageId={messageId}
        serverId={message.serverId}
        onToggleReaction={onToggleReaction}
        placement="action"
      />
    ) : null;
  const hoverActions =
    addReactionAction || replyButton || threadButton ? (
      <div className="flex shrink-0 items-center">
        {addReactionAction}
        {replyButton}
        {threadButton}
      </div>
    ) : null;

  // With ticks the hover actions and then the ticks end the message itself, above its reactions.
  // The actions take the height of a line, so the ticks stay level with the last one, and the row
  // is as high as one without ticks.
  const ticksMark =
    ticks && !isDeleted && !isEditing ? (
      <MessageTicks state={ticks.state} reader={ticks.reader} />
    ) : null;
  const withTicks = (body: React.ReactNode) =>
    ticksMark ? (
      <div className="min-h-6">
        <div className="flex items-start gap-1.5">
          <div className="min-w-0 flex-1">{body}</div>
          {hoverActions && <div className="flex h-5 shrink-0 items-center">{hoverActions}</div>}
          {ticksMark}
        </div>
      </div>
    ) : (
      body
    );

  const rowProps = {
    id: `message-${messageId}`,
    "data-message-id": messageId,
    role: "option",
    "aria-selected": isSelected,
    onContextMenu: handleContextMenu,
    ...longPressProps,
  } as const;
  const stateClasses = [
    isSelected && "border-l-2 border-rim-accent bg-rim-accent/5",
    isDeleteConfirming && "border-l-2 border-rim-danger bg-rim-danger/10",
    isHighlighted && "bg-rim-accent/10",
  ];

  // --- Ultra-compact: IRC-style single line ---
  if (isUltraCompact) {
    return (
      <div
        {...rowProps}
        className={cn(
          "group flex items-baseline gap-1.5 rounded px-2 py-0.5 transition-colors hover:bg-white/[0.03]",
          ...stateClasses,
        )}
      >
        <span className="shrink-0 text-xs text-rim-text-faint">
          {formatShortTime(message.sentAt)}
        </span>
        {agentMark}
        {!hideAuthorLine && (
          <span
            className="shrink-0 text-sm font-semibold text-rim-accent"
            {...bindUserContextMenu?.({ userId: message.authorId, displayName: author.name })}
          >
            {author.name}
            {author.isBot && <BotBadge className="ml-1 align-middle" />}:
          </span>
        )}
        {isDeleted ? (
          <DeletedMessageText variant="inline" />
        ) : isEditing ? (
          <div className="min-w-0 flex-1">
            <MessageEditForm
              messageId={messageId}
              initialText={messageText}
              editError={editError}
              onSaveEdit={onSaveEdit}
              onCancelEdit={onCancelEdit}
            />
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            {withTicks(
              <>
                {replyQuote}
                {covered(
                  <FoldableText
                    messageId={messageId}
                    onToggle={handlers.onFoldToggle}
                    // An edited message's last paragraph flows inline, so the marker follows its text.
                    innerClassName={
                      message.editedAt ? "[&>.prose-rim>p:last-child]:inline" : undefined
                    }
                  >
                    <MessageText {...textProps("inline")} />
                    {message.editedAt && (
                      <>
                        {" "}
                        <EditedMark editedAt={message.editedAt} />
                        <br />
                      </>
                    )}
                  </FoldableText>,
                )}
                {!isCovered && media}
              </>,
            )}
            {reactions}
            {threadSummary}
          </div>
        )}
        {!ticksMark && hoverActions}
      </div>
    );
  }

  // --- Comfortable and Compact modes ---
  const contentProps = {
    messageId,
    isDeleted,
    isEditing,
    editError,
    editedAt: message.editedAt,
    onSaveEdit,
    onCancelEdit,
  };
  // Only the text folds, and not while it is being edited or once it is deleted.
  const content = (variant: MessageTextVariant) => {
    const body = <MessageContent {...contentProps} {...textProps(variant)} />;
    if (isDeleted || isEditing) return body;
    return covered(
      <FoldableText messageId={messageId} onToggle={handlers.onFoldToggle}>
        {body}
      </FoldableText>,
    );
  };

  return (
    <div
      {...rowProps}
      className={cn(
        "group flex items-start gap-3 rounded-lg px-2 transition-colors hover:bg-white/[0.03]",
        isCompact ? "py-1" : "py-1.5",
        ...stateClasses,
      )}
    >
      {hideAvatar ? (
        // Preserve alignment: invisible placeholder matching avatar width
        <div className={cn("shrink-0", isCompact ? "w-5" : "w-8")} />
      ) : (
        <MessageAvatar
          authorId={message.authorId}
          author={author}
          compact={isCompact}
          bindUserContextMenu={bindUserContextMenu}
        />
      )}
      <div className="min-w-0 flex-1">
        {withTicks(
          <>
            {hideAuthorLine ? (
              // Grouped continuation: inline timestamp prefix (compact) or on hover (comfortable)
              isCompact ? (
                <div className="flex items-baseline gap-1.5">
                  <span className="shrink-0 text-xs text-rim-text-faint">
                    {formatShortTime(message.sentAt)}
                  </span>
                  {agentMark}
                  <div className="min-w-0 flex-1">
                    {replyQuote}
                    {content("compact")}
                  </div>
                </div>
              ) : (
                <div className="relative">
                  {/* In the gutter beside the text: the time on hover, then an agent's mark, level
                      with the first line when the time takes two. */}
                  <span className="absolute right-full top-0.5 mr-1.5 flex items-center gap-1">
                    <span className="text-right text-xs text-rim-text-faint opacity-0 transition-opacity group-hover:opacity-100">
                      {formatShortTime(message.sentAt)}
                    </span>
                    {agentMark && <span className="flex h-4 self-start">{agentMark}</span>}
                  </span>
                  {replyQuote}
                  {content("grouped")}
                </div>
              )
            ) : (
              // First in group or ungrouped: full header
              <>
                <MessageHeader
                  authorId={message.authorId}
                  author={author}
                  sentAt={message.sentAt}
                  isPinned={message.isPinned}
                  forwardedFromMessageId={message.forwardedFromMessageId}
                  forwardedFrom={message.forwardedFrom}
                  encrypted={encrypted}
                  beforeEncryption={message.beforeEncryption}
                  postedByAgent={postedByAgent}
                  onNavigateToForwardedSource={handlers.onNavigateToForwardedSource}
                  bindUserContextMenu={bindUserContextMenu}
                />
                {replyQuote}
                {content("full")}
              </>
            )}
            {!isDeleted && !isCovered && media}
          </>,
        )}
        {!isDeleted && reactions}
        {threadSummary}
      </div>
      {!ticksMark && hoverActions}
    </div>
  );
}, areMessageItemPropsEqual);
