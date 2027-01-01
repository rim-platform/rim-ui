import type { MessageE2ee, MessageEncryptionFacts } from "../../../core/types/messages";
import type { E2eeNotice, TimelineMessage } from "../../e2ee/utils/timeline";

/** The time `minute` minutes into the day every fixture message is sent on. */
export function at(minute: number): string {
  return new Date(Date.UTC(2026, 11, 29, 10, minute)).toISOString();
}

/** A message sent at `minute`, from the other person unless `overrides` names someone else. */
export function message(minute: number, overrides: Partial<TimelineMessage> = {}): TimelineMessage {
  return {
    id: `m-${minute}`,
    serverId: "ws-1",
    conversationId: "conv-1",
    authorId: "bob",
    author: null,
    text: `message ${minute}`,
    hasAttachments: false,
    isPinned: false,
    mentionedUserIds: [],
    forwardedFromMessageId: null,
    forwardedFrom: null,
    isDeleted: false,
    sentAt: at(minute),
    reactions: [],
    attachments: [],
    linkPreviews: [],
    ...overrides,
  };
}

/** What a device's store keeps about an encrypted message in the given state. */
export function e2ee(
  status: MessageE2ee["status"],
  senderPrincipalId = "rimp1_bob",
): Pick<TimelineMessage, "e2ee"> {
  return {
    e2ee: { status, incarnation: 1, epoch: 1, senderDeviceId: "d-1", senderPrincipalId },
  };
}

/** The envelope of an encrypted message as the server returns it. */
export const ENCRYPTION: MessageEncryptionFacts = {
  incarnation: 1,
  epoch: 1,
  senderDeviceId: "d-1",
  frankingReceipt: "",
  frankingKeyId: 1,
  sentAtUs: "0",
};

/** A notice line of the encryption at `minute`. */
export function encryptionNotice(minute: number, e2eeNotice: E2eeNotice): TimelineMessage {
  return message(minute, { id: `notice-${minute}`, authorId: "", text: "", e2eeNotice });
}
