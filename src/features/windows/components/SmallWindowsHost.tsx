import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";

import { useShellStore } from "../../../shell/state/useShellStore";
import { OwnWindowContext } from "../../../shared/ui/ownWindow";
import { activeWindowId, setActiveWindow } from "../../../shared/utils/appWindows";
import { AgentSessionWindow } from "../../agents/components/sessions/AgentSessionWindow";
import { leaveConversationView } from "../../conversations/state/conversationLeft";
import { closeAllSmallWindows, smallWindowOf } from "../runtime/smallWindows";
import { showMainWindow } from "../runtime/showMainWindow";
import { useSmallWindowsStore, type SmallWindowContent } from "../state/useSmallWindowsStore";
import { ChatWindow } from "./ChatWindow";

/** What a small window shows. */
function Content({ content }: { content: SmallWindowContent }) {
  switch (content.kind) {
    case "agent-session":
      return <AgentSessionWindow sessionKey={content.key} />;
    case "chat": {
      const { workspaceId, conversationId } = content;
      return (
        <ChatWindow
          key={`${workspaceId} ${conversationId}`}
          workspaceId={workspaceId}
          conversationId={conversationId}
        />
      );
    }
  }
}

/**
 * Draws every small window's content from the main page, so it shares the page's state. When it
 * goes, as on signing out or locking, the small windows close.
 */
export function SmallWindowsHost() {
  const windows = useSmallWindowsStore((s) => s.windows);
  const qc = useQueryClient();

  // A chat is left when its window closes or shows another, unless all close with this.
  useEffect(
    () =>
      useSmallWindowsStore.subscribe(({ windows: open }, previous) => {
        for (const { content } of previous.windows) {
          if (content.kind !== "chat" || open.some((item) => item.content === content)) continue;
          leaveConversationView(qc, content.workspaceId, content.conversationId);
        }
      }),
    [qc],
  );

  useEffect(() => {
    // Loading the page again ends the windows, which have to be empty by then.
    window.addEventListener("beforeunload", closeAllSmallWindows);
    return () => {
      window.removeEventListener("beforeunload", closeAllSmallWindows);
      closeAllSmallWindows();
    };
  }, []);

  // A page opened from a small window shows in the main one, which comes forward; but for a page
  // that has a window of its own.
  useEffect(
    () =>
      useShellStore.subscribe(({ mainSurface }, previous) => {
        if (mainSurface === previous.mainSurface || activeWindowId() === null) return;
        if (mainSurface.kind === "agent-session" && smallWindowOf(mainSurface)) return;
        setActiveWindow(null);
        showMainWindow();
      }),
    [],
  );

  return windows.map(({ id, content, win, root }) =>
    createPortal(
      <OwnWindowContext value={{ id, win }}>
        <Content content={content} />
      </OwnWindowContext>,
      root,
      id,
    ),
  );
}
