import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import type { AuthorBan } from "../utils/banStatus";
import type { PresenceStatus } from "./Avatar";
import type { BotInfo } from "../../core/graphql/generated/schema-types";
import type { HandleView } from "../utils/handles";
import { UserCardContent } from "./UserCardContent";
import { useOwnWindow } from "./ownWindow";
import { Z } from "./zIndex";

interface UserHoverCardPortalProps {
  userId: string;
  isFormerMember?: boolean;
  ban?: AuthorBan;
  username: string;
  /** How the person's handle reads; see `UserCardContent`. */
  handle?: HandleView | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  statusText?: string | null;
  role?: string;
  /** The person is a bot: the card shows what its adder says and offers no message or block. */
  isBot?: boolean;
  /** What the person who added a bot says about it. */
  bot?: BotInfo | null;
  joinedAt?: string;
  bio?: string | null;
  presenceStatus?: PresenceStatus | null;
  isCurrentUser?: boolean;
  /** Opens the direct message with this person. */
  onSendDm?: () => void;
  /** The Block… action, asked for as the card opens; see `UserCardContent`. */
  blockAction?: () => (() => void) | undefined;
  anchorRect: DOMRect;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  /** Closes a card opened on purpose rather than by hovering: on Escape or a press outside it. */
  onDismiss?: () => void;
}

export function UserHoverCardPortal({
  userId,
  isFormerMember,
  ban,
  username,
  handle,
  displayName,
  avatarUrl,
  statusText,
  role,
  isBot,
  bot,
  joinedAt,
  bio,
  presenceStatus,
  isCurrentUser,
  onSendDm,
  blockAction,
  anchorRect,
  onMouseEnter,
  onMouseLeave,
  onDismiss,
}: UserHoverCardPortalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const { win } = useOwnWindow();

  useEffect(() => {
    if (!onDismiss) return;
    const doc = win.document;
    const onPointerDown = (event: PointerEvent) => {
      if (!cardRef.current?.contains(event.target as Node)) onDismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    doc.addEventListener("pointerdown", onPointerDown, true);
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true);
      doc.removeEventListener("keydown", onKeyDown);
    };
  }, [onDismiss, win]);

  const cardWidth = 288; // w-72
  const cardHeight = 320; // estimated max height
  const gap = 8;

  // Horizontal: prefer right of anchor, flip left if not enough space
  const spaceRight = win.innerWidth - anchorRect.right;
  const flipHorizontal = spaceRight < cardWidth + gap;

  // Vertical: prefer aligning top with anchor, flip up if card overflows bottom
  const spaceBelow = win.innerHeight - anchorRect.top;
  const flipVertical = spaceBelow < cardHeight + gap;

  let top: number;
  if (flipVertical) {
    // Position above: card bottom aligns with anchor bottom
    top = Math.max(gap, anchorRect.bottom - cardHeight);
  } else {
    // Position below-ish: card top aligns near anchor top
    top = Math.max(gap, anchorRect.top);
  }

  // Clamp to viewport
  top = Math.min(top, win.innerHeight - cardHeight - gap);
  top = Math.max(gap, top);

  const cardStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: Z.POPOVER,
    top,
    ...(flipHorizontal
      ? { right: Math.max(gap, win.innerWidth - anchorRect.left + gap) }
      : { left: Math.min(anchorRect.right + gap, win.innerWidth - cardWidth - gap) }),
  };

  return createPortal(
    <div
      ref={cardRef}
      // A card that Escape closes says so to the shell, which then leaves the key to it.
      role={onDismiss ? "dialog" : undefined}
      aria-label={onDismiss ? (displayName ?? username) : undefined}
      style={cardStyle}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="w-72 rounded-xl border border-rim-line bg-rim-panel shadow-xl p-4"
    >
      <UserCardContent
        isFormerMember={isFormerMember}
        ban={ban}
        userId={userId}
        username={username}
        handle={handle}
        displayName={displayName}
        avatarUrl={avatarUrl}
        statusText={statusText}
        role={role}
        isBot={isBot}
        bot={bot}
        joinedAt={joinedAt}
        bio={bio}
        presenceStatus={presenceStatus}
        isCurrentUser={isCurrentUser}
        onSendDm={onSendDm}
        blockAction={blockAction}
      />
    </div>,
    win.document.body,
  );
}
