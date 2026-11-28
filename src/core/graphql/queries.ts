import { gql } from "graphql-request";

import {
  MESSAGE_BOT_FIELDS,
  MESSAGE_POSTED_VIA_FIELDS,
  MESSAGE_WITH_REACTIONS,
} from "../../graphql/fragments/message";

/** The variables of a timeline page read. */
const MESSAGES_VARIABLES = `
    $serverId: ID!
    $conversationId: ID!
    $dir: PageDir!
    $limit: Int!
    $includeDeleted: Boolean!
    $cursor: MessageCursorInput
`;

/** The arguments of `messages` in a timeline page read. */
const MESSAGES_ARGUMENTS = `
      serverId: $serverId
      conversationId: $conversationId
      dir: $dir
      limit: $limit
      includeDeleted: $includeDeleted
      cursor: $cursor
`;

/** A timeline page's cursors and page info. */
const MESSAGES_PAGE_INFO = `
      next {
        sentAt
        messageId
      }
      prev {
        sentAt
        messageId
      }
      pageInfo {
        hasNext
        hasPrev
      }
`;

export const MESSAGES_QUERY = gql`
  query Messages(${MESSAGES_VARIABLES}) {
    messages(${MESSAGES_ARGUMENTS}) {
      items {
        ...MessageWithReactions
      }
      ${MESSAGES_PAGE_INFO}
    }
  }
  ${MESSAGE_WITH_REACTIONS}
`;

/** The same with `Message.editedAt`, for a server that lists `message_edited_at`. */
export const MESSAGES_WITH_EDITS_QUERY = gql`
  query MessagesWithEdits(${MESSAGES_VARIABLES}) {
    messages(${MESSAGES_ARGUMENTS}) {
      items {
        ...MessageWithReactions
        editedAt
      }
      ${MESSAGES_PAGE_INFO}
    }
  }
  ${MESSAGE_WITH_REACTIONS}
`;

/** The same with `Message.editedAt` and `Message.flagged`, for a server that lists `message_flag`. */
export const MESSAGES_WITH_FLAGS_QUERY = gql`
  query MessagesWithFlags(${MESSAGES_VARIABLES}) {
    messages(${MESSAGES_ARGUMENTS}) {
      items {
        ...MessageWithReactions
        editedAt
        flagged
      }
      ${MESSAGES_PAGE_INFO}
    }
  }
  ${MESSAGE_WITH_REACTIONS}
`;

/** The same with the author's bot disclosure, for a server that lists `bot_disclosure`. */
export const MESSAGES_WITH_BOTS_QUERY = gql`
  query MessagesWithBots(${MESSAGES_VARIABLES}) {
    messages(${MESSAGES_ARGUMENTS}) {
      items {
        ...MessageWithReactions
        ...MessageBotFields
        editedAt
        flagged
      }
      ${MESSAGES_PAGE_INFO}
    }
  }
  ${MESSAGE_WITH_REACTIONS}
  ${MESSAGE_BOT_FIELDS}
`;

/** The same with `Message.postedVia`, for a server that lists `message_posted_via`. */
export const MESSAGES_WITH_AGENTS_QUERY = gql`
  query MessagesWithAgents(${MESSAGES_VARIABLES}) {
    messages(${MESSAGES_ARGUMENTS}) {
      items {
        ...MessageWithReactions
        ...MessageBotFields
        ...MessagePostedViaFields
        editedAt
        flagged
      }
      ${MESSAGES_PAGE_INFO}
    }
  }
  ${MESSAGE_WITH_REACTIONS}
  ${MESSAGE_BOT_FIELDS}
  ${MESSAGE_POSTED_VIA_FIELDS}
`;

/** The timeline page documents, for `messageReadDocument`. */
export const MESSAGES_DOCUMENTS = {
  plain: MESSAGES_QUERY,
  withEdits: MESSAGES_WITH_EDITS_QUERY,
  withFlags: MESSAGES_WITH_FLAGS_QUERY,
  withBots: MESSAGES_WITH_BOTS_QUERY,
  withAgents: MESSAGES_WITH_AGENTS_QUERY,
};
