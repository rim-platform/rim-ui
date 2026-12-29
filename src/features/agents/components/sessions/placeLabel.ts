import { queryClient } from "../../../../core/query/queryClient";
import type { Place } from "../../../../shell/state/useShellStore";
import { knownConversation } from "../../../conversations/api/useConversation";
import { conversationLabel } from "../../../conversations/utils";
import { useProjectsStore } from "../../../projects/state/useProjectsStore";
import { showInvisibleCharacters } from "../../runtime/invisibleCharacters";

/** How a place to return to is named, from what the app has already; nothing is fetched. */
export function placeLabel(place: Place): string {
  const { surface } = place;
  switch (surface.kind) {
    case "conversation": {
      const conversation = knownConversation(
        queryClient,
        place.workspaceId,
        place.conversationId ?? undefined,
      );
      if (!conversation) return "chat";
      return conversation.title
        ? showInvisibleCharacters(conversationLabel(conversation))
        : "your conversation";
    }
    case "project": {
      const project = useProjectsStore.getState().projects.find((item) => item.id === surface.id);
      return project ? showInvisibleCharacters(project.about.name) : "Projects";
    }
    case "home":
      return "Home";
    case "unreads":
      return "Unreads";
    case "settings":
      return "Settings";
    case "projects":
      return "Projects";
    case "audit-log":
      return "the audit log";
    case "dm-requests":
      return "message requests";
    case "plugin":
      return "the plugin's page";
    case "agent-sessions":
    case "agent-session":
      return "agent sessions";
  }
}
