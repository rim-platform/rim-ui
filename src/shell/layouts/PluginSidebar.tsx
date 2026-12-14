import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { ConversationTypeEnum } from "../../core/graphql/generated/schema-types";
import { useConversation } from "../../features/conversations/api/useConversation";
import { useWorkspaceStore } from "../../features/workspaces/state/useWorkspaceStore";
import { cn } from "../../shared/ui/cn";
import { closeOnEscape } from "../hooks/overlayEscape";
import { useOverlayFocus } from "../hooks/useOverlayFocus";
import { useShellStore } from "../state/useShellStore";

interface PluginSidebarProps {
  label: string;
  narrow: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A plugin surface beside the current page, or in its place in a narrow window. */
export function PluginSidebar({ label, narrow, onClose, children }: PluginSidebarProps) {
  const ref = useRef<HTMLElement>(null);
  useOverlayFocus(ref);
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [label, narrow]);
  return (
    <aside
      ref={ref}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => closeOnEscape(event, onClose)}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden bg-rim-panel outline-none",
        narrow ? "flex-1" : "w-[min(360px,45%)] shrink-0 border-l border-rim-line",
      )}
    >
      {narrow && <BackToPageButton onClick={onClose} />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
    </aside>
  );
}

function BackToPageButton({ onClick }: { onClick: () => void }) {
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const surface = useShellStore((s) => s.mainSurface.kind);
  const selectedConversationId = useShellStore((s) => s.selectedConversationId);
  const { data: conversation } = useConversation(
    workspaceId,
    surface === "conversation" ? selectedConversationId : null,
  );
  const destination =
    surface === "conversation"
      ? conversation?.conversationType === ConversationTypeEnum.CHANNEL && conversation.title
        ? `#${conversation.title}`
        : "conversation"
      : surface === "home"
        ? "Home"
        : null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full shrink-0 items-center gap-2 border-b border-rim-line px-3 py-2 text-left text-sm text-rim-text-muted transition hover:bg-white/5 hover:text-rim-text"
    >
      <ArrowLeft aria-hidden className="h-4 w-4 shrink-0" />
      <span className="truncate">{destination ? `Back to ${destination}` : "Back"}</span>
    </button>
  );
}
