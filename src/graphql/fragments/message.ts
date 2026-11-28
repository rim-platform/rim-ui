import { gql } from "graphql-request";

export const ATTACHMENT_FIELDS = gql`
  fragment AttachmentFields on Attachment {
    id
    filename
    contentType
    sizeBytes
    status
    blobSha256
  }
`;

/** The envelope facts of an encrypted message, without the ciphertext (the feed asks for it). */
export const ENCRYPTION_FIELDS = gql`
  fragment EncryptionFields on MessageEncryption {
    incarnation
    epoch
    senderDeviceId
    frankingReceipt
    frankingKeyId
    sentAtUs
  }
`;

export const MESSAGE_FIELDS = gql`
  fragment MessageFields on Message {
    id
    serverId
    conversationId
    threadId
    rootThreadId
    authorId
    author {
      id
      username
      displayName
      avatarUrl
      principalId
      handle
      banned
      bannedUntil
      banReason
    }
    text
    hasAttachments
    parentMessageId
    isPinned
    isDeleted
    mentionedUserIds
    forwardedFromMessageId
    forwardedFrom {
      id
      conversationId
      author {
        id
        username
        displayName
      }
    }
    sentAt
    attachments {
      ...AttachmentFields
    }
    linkPreviews {
      id
      url
      title
      description
      imageUrl
      siteName
    }
    encryption {
      ...EncryptionFields
    }
  }
  ${ATTACHMENT_FIELDS}
  ${ENCRYPTION_FIELDS}
`;

/**
 * The bot disclosure of a message's author, merged into the `author` selection of
 * `MessageFields`. Asked for only from a server that lists `bot_disclosure`.
 */
export const MESSAGE_BOT_FIELDS = gql`
  fragment MessageBotFields on Message {
    author {
      isBot
      bot {
        runBy
        readsGoTo
        addedByName
      }
    }
  }
`;

/**
 * How a message was posted when not by the person's own client. Asked for only from a server
 * that lists `message_posted_via`.
 */
export const MESSAGE_POSTED_VIA_FIELDS = gql`
  fragment MessagePostedViaFields on Message {
    postedVia
  }
`;

export const REACTION_FIELDS = gql`
  fragment ReactionFields on ReactionGroup {
    emoji
    count
    reactedByMe
    userIds
  }
`;

export const MESSAGE_WITH_REACTIONS = gql`
  fragment MessageWithReactions on Message {
    ...MessageFields
    reactions {
      ...ReactionFields
    }
  }
  ${MESSAGE_FIELDS}
  ${REACTION_FIELDS}
`;
