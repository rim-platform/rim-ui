import type { Mock } from "vitest";

import {
  ConversationTypeEnum,
  NotificationReason,
} from "../../../core/graphql/generated/schema-types";
import {
  baseReadHandlers,
  makeConversation,
  routeRequests,
} from "../../conversations/__fixtures__/conversations";
import { ASK } from "../../agents/runtime/posting";
import type { ConversationSummary } from "../../conversations/types";
import type { NotificationItem } from "../../notifications/api/useNotifications";
import { defaultTeams } from "../state/projectTeam";
import type { HandoffNote, Project, ProjectPlaces } from "../state/useProjectsStore";

/** A project that covers `places`, with nothing else set, made and last edited at `at`. */
export function makeProject(
  id: string,
  name: string,
  places: ProjectPlaces,
  local: Partial<Project["local"]> = {},
  at = "2026-12-10T08:00:00.000Z",
): Project {
  return {
    id,
    createdAt: at,
    about: { name, places, links: [], editedAt: at },
    local: {
      folder: null,
      profileId: null,
      model: null,
      agentsRead: false,
      posting: ASK,
      notes: [],
      identities: {},
      ownRimConnections: {},
      brief: null,
      briefPrompt: null,
      lastSeenBriefAt: null,
      teams: defaultTeams(),
      ...local,
    },
  };
}

/** A handoff note saved at `savedAt`, with the fields given and the rest empty. */
export function makeNote(
  id: string,
  savedAt: string,
  fields: Partial<Pick<HandoffNote, "done" | "open" | "next">>,
): HandoffNote {
  return {
    id,
    savedAt,
    editedAt: null,
    done: "",
    open: "",
    next: "",
    ...fields,
    sessionKey: null,
  };
}

/** An unread mention in a channel, or in another kind of conversation. */
export function makeMention(
  id: string,
  serverId: string,
  conversationId: string,
  conversationType = ConversationTypeEnum.CHANNEL,
): NotificationItem {
  return {
    id,
    serverId,
    conversationId,
    messageId: `m-${id}`,
    reason: NotificationReason.MENTION,
    createdAt: "2026-12-10T09:00:00.000Z",
    readAt: null,
    conversation: { id: conversationId, title: "general", conversationType, memberIds: [] },
    message: {
      id: `m-${id}`,
      conversationId,
      threadId: null,
      authorId: "u-alice",
      author: { id: "u-alice", username: "alice", displayName: "Alice" },
      text: `text of ${id}`,
      isDeleted: false,
      sentAt: "2026-12-10T09:00:00.000Z",
      encryption: null,
    },
  };
}

/** A channel of `serverId`. */
export function makeChannel(
  serverId: string,
  id: string,
  title: string,
  fields: Partial<ConversationSummary> = {},
): ConversationSummary {
  return makeConversation({ id, serverId, title, ...fields });
}

/** What a server in these tests holds, by workspace id; an `Error` fails that read. */
export interface ServedWorkspaces {
  channels?: Record<string, ConversationSummary[] | Error>;
  counts?: Record<string, Record<string, number> | Error>;
  mentions?: Record<string, NotificationItem[] | Error>;
}

/** Answers the reads of the project screens for the workspaces Alpha (`w1`) and Beta (`w2`). */
export function serveProjects(requestMock: Mock, served: ServedWorkspaces = {}): void {
  const of = <T>(all: Record<string, T | Error> | undefined, id: unknown, none: T): T => {
    const value = all?.[id as string] ?? none;
    if (value instanceof Error) throw value;
    return value;
  };
  const pageInfo = { hasNext: false, hasPrev: false };
  routeRequests(requestMock, {
    ...baseReadHandlers,
    "query MyServers": () => ({
      myServers: [
        { id: "w1", name: "Alpha", owner: null },
        { id: "w2", name: "Beta", owner: null },
      ],
    }),
    "query Channels": (vars) => {
      const items = of(served.channels, vars.serverId, []);
      const { joinedOnly } = vars.filter as { joinedOnly: boolean };
      return {
        channels: { items: joinedOnly ? items.filter((c) => c.isMember) : items, pageInfo },
      };
    },
    "query UnreadCounts": (vars) => ({
      unreadCounts: Object.entries(of(served.counts, vars.workspaceId, {})).map(
        ([conversationId, count]) => ({ conversationId, count }),
      ),
    }),
    "query MyNotifications": (vars) => ({
      myNotifications: { items: of(served.mentions, vars.serverId, []), next: null, pageInfo },
    }),
    "mutation MarkNotificationsRead": () => ({ markNotificationsRead: 1 }),
  });
}
