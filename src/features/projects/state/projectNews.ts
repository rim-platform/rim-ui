import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import type { NotificationItem } from "../../notifications/api/useNotifications";
import { placeCovers } from "./projectPlaces";
import type { Project } from "./useProjectsStore";

/** The unread messages of one place of a project. */
export type ProjectNewsRow =
  | { kind: "channel"; workspaceId: string; conversationId: string; count: number }
  /** A whole workspace, with how many of its channels have something unread. */
  | { kind: "workspace"; workspaceId: string; count: number; channels: number };

/** What is unread in a project's places. */
export interface ProjectNews {
  /** The unread mentions and replies, in the order given. */
  mentions: NotificationItem[];
  /** A row for each place with something unread. */
  rows: ProjectNewsRow[];
  mentionCount: number;
  messageCount: number;
}

/**
 * What is unread in a project's places. Only channels count: direct messages and groups never do,
 * in a workspace covered whole either.
 *
 * @param items - The unread mentions and replies of every workspace.
 * @param counts - The unread messages of each conversation.
 * @param spaceOf - The workspace or direct space of each conversation in `counts`.
 * @param joinedIn - The channels the person joined in a workspace.
 */
export function projectNews(
  project: Project,
  items: readonly NotificationItem[],
  counts: Readonly<Record<string, number>>,
  spaceOf: Readonly<Record<string, string>>,
  joinedIn: (workspaceId: string) => ReadonlySet<string> | undefined,
): ProjectNews {
  const { places } = project.about;
  const mentions = items.filter(
    (item) =>
      item.conversation?.conversationType === ConversationTypeEnum.CHANNEL &&
      placeCovers(places, item.serverId, item.conversationId),
  );
  const unreadIn = (workspaceId: string, conversationId: string) =>
    spaceOf[conversationId] === workspaceId ? (counts[conversationId] ?? 0) : 0;
  const rows: ProjectNewsRow[] = [];
  for (const [workspaceId, place] of Object.entries(places)) {
    if (!place.all) {
      for (const conversationId of place.channelIds) {
        const count = unreadIn(workspaceId, conversationId);
        if (count > 0) rows.push({ kind: "channel", workspaceId, conversationId, count });
      }
      continue;
    }
    const unread = [...(joinedIn(workspaceId) ?? [])]
      .map((conversationId) => unreadIn(workspaceId, conversationId))
      .filter((count) => count > 0);
    if (unread.length > 0) {
      const count = unread.reduce((total, one) => total + one, 0);
      rows.push({ kind: "workspace", workspaceId, count, channels: unread.length });
    }
  }
  return {
    mentions,
    rows,
    mentionCount: mentions.length,
    messageCount: rows.reduce((total, row) => total + row.count, 0),
  };
}
