/**
 * What "Ask agent…" attaches to a prompt: a `rim://` link to the channel or message and a short
 * hint naming its ids, so the agent reads it through RIM's tools, under its grants. No message
 * text is ever put in the prompt.
 */

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import type { ContentBlock } from "../acp/acpClient";
import type { PromptContext } from "../acp/agentSession";

/** A channel, or a message in it, the person asks an agent about. */
export interface AskSubject {
  workspaceId: string;
  conversationId: string;
  /** The message, or `null` for the whole channel. */
  messageId: string | null;
  /** The channel's name as RIM knows it, without the "#". */
  channelName: string;
  /** The workspace's name as RIM knows it. */
  workspaceName: string;
}

/** Why a direct message or a group can't be asked about. */
export const NOT_FOR_DIRECT = "Agents can't be given direct messages or groups yet.";

/** Why an encrypted conversation can't be asked about. */
export const NOT_FOR_ENCRYPTED = "Agents can't read encrypted conversations yet.";

/** The longest a name may be in the link an agent is given. */
const NAME_LENGTH = 80;

/** What is known of a conversation when deciding whether it can be asked about. */
export interface AskableConversation {
  conversationType: ConversationTypeEnum | string;
  encryptedAt?: string | null;
}

/**
 * Why a conversation can't be asked about, or `null` when it can: only a channel a grant could
 * cover, so not a direct message, a group, anything in a direct space, or anything encrypted.
 *
 * @param inDirectSpace - Whether its workspace is a direct space.
 */
export function cannotAskAbout(
  conversation: AskableConversation,
  inDirectSpace: boolean,
): string | null {
  if (inDirectSpace || conversation.conversationType !== ConversationTypeEnum.CHANNEL) {
    return NOT_FOR_DIRECT;
  }
  if (conversation.encryptedAt) return NOT_FOR_ENCRYPTED;
  return null;
}

/** A name on one line, cut to {@link NAME_LENGTH} characters. */
function oneLine(name: string): string {
  const line = name.replace(/\s+/gu, " ").trim();
  return line.length > NAME_LENGTH ? `${line.slice(0, NAME_LENGTH - 1)}…` : line;
}

/**
 * The `rim://` reference to a conversation, or to a message in it:
 * `rim://workspace/<workspaceId>/conversation/<conversationId>[/message/<messageId>]`.
 */
export function rimReference(subject: AskSubject): string {
  const base = `rim://workspace/${encodeURIComponent(subject.workspaceId)}/conversation/${encodeURIComponent(subject.conversationId)}`;
  return subject.messageId === null
    ? base
    : `${base}/message/${encodeURIComponent(subject.messageId)}`;
}

/** A conversation, or a message in it, as a `rim://` reference names it. */
export interface RimReference {
  workspaceId: string;
  conversationId: string;
  /** The message, or `null` for the whole conversation. */
  messageId: string | null;
}

/** One id in a `rim://` reference: the characters `encodeURIComponent` leaves or writes. */
const ID_PART = "([A-Za-z0-9\\-_.!~*'()%]+)";

/** A `rim://` reference, its ids still percent-encoded. */
const REFERENCE = new RegExp(
  `^rim://workspace/${ID_PART}/conversation/${ID_PART}(?:/message/${ID_PART})?$`,
  "u",
);

/** `part` decoded from a URI, or `null` when it is not valid percent-encoding. */
function decodePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

/**
 * Reads a `rim://` reference as {@link rimReference} writes it.
 *
 * @returns The ids it names, decoded, or `null` when `uri` is not such a reference.
 */
export function parseRimReference(uri: string): RimReference | null {
  const match = REFERENCE.exec(uri);
  if (!match) return null;
  const [, workspacePart, conversationPart, messagePart] = match;
  const workspaceId = decodePart(workspacePart);
  const conversationId = decodePart(conversationPart);
  if (workspaceId === null || conversationId === null) return null;
  if (messagePart === undefined) return { workspaceId, conversationId, messageId: null };
  const messageId = decodePart(messagePart);
  return messageId === null ? null : { workspaceId, conversationId, messageId };
}

/** What the chip above the composer says, "About: #backend" or "About: a message in #backend". */
export function askChipLabel(subject: Pick<AskSubject, "messageId" | "channelName">): string {
  const channel = `#${subject.channelName}`;
  return subject.messageId === null ? `About: ${channel}` : `About: a message in ${channel}`;
}

/**
 * What the prompt carries after the person's words: a link to the channel or the message and a
 * hint that names its ids, with the subject kept to show the chip again.
 */
export function askContext(subject: AskSubject): PromptContext {
  const channel = `#${oneLine(subject.channelName)}`;
  const link: ContentBlock = {
    type: "resource_link",
    uri: rimReference(subject),
    name:
      subject.messageId === null
        ? `${channel} in ${oneLine(subject.workspaceName)}`
        : `Message in ${channel}`,
    title: null,
    mimeType: null,
  };
  const hint: ContentBlock = { type: "text", text: hintSentence(subject) };
  return { label: askChipLabel(subject), blocks: [link, hint], subject };
}

/** The hint that names a reference's ids, as the prompt carries it. */
function hintSentence(reference: RimReference): string {
  const message = reference.messageId === null ? "" : `, message ${reference.messageId}`;
  return `About this RIM conversation: workspace ${reference.workspaceId}, conversation ${reference.conversationId}${message}. Use RIM's tools to read it.`;
}

/** `text` with every character a regular expression treats specially escaped. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** Stands in for an id while the hint's matchers are built from {@link hintSentence}. */
const ID_SLOT = "\u0000";

/**
 * A matcher of the whole hint, with or without a message id, any id one run of non-spaces,
 * capturing the ids in the order the hint names them.
 */
function hintMatcher(withMessage: boolean): RegExp {
  const sentence = hintSentence({
    workspaceId: ID_SLOT,
    conversationId: ID_SLOT,
    messageId: withMessage ? ID_SLOT : null,
  });
  return new RegExp(`^${sentence.split(ID_SLOT).map(escapeRegExp).join("(\\S+)")}$`, "u");
}

const HINT_WITH_MESSAGE = hintMatcher(true);
const HINT_WITHOUT_MESSAGE = hintMatcher(false);

/**
 * The reference the hint names, or `null` when `text` is not the hint, whole.
 *
 * @param text - A replayed text block, trimmed.
 */
function hintReference(text: string): RimReference | null {
  const withMessage = HINT_WITH_MESSAGE.exec(text);
  if (withMessage) {
    const [, workspaceId, conversationId, messageId] = withMessage;
    return { workspaceId, conversationId, messageId };
  }
  const withoutMessage = HINT_WITHOUT_MESSAGE.exec(text);
  if (withoutMessage) {
    const [, workspaceId, conversationId] = withoutMessage;
    return { workspaceId, conversationId, messageId: null };
  }
  return null;
}

/** The chip of a replayed prompt about a channel, when its own name was not replayed. */
export const ABOUT_A_CHANNEL = "About: a RIM channel";

/** The chip of a replayed prompt about a message, when its own name was not replayed. */
export const ABOUT_A_MESSAGE = "About: a message in a RIM channel";

/** Whether `chip` is {@link ABOUT_A_CHANNEL} or {@link ABOUT_A_MESSAGE}, which name nothing. */
export function isGenericChip(chip: string): boolean {
  return chip === ABOUT_A_CHANNEL || chip === ABOUT_A_MESSAGE;
}

/** The context "Ask agent…" attached to a prompt, as an agent replays it. */
export interface ReplayedContext {
  /**
   * What the prompt's chip says: the link's name when it has one, else {@link ABOUT_A_CHANNEL}
   * or {@link ABOUT_A_MESSAGE}.
   */
  label: string;
  /** The channel, or the message in it, the context points at. */
  reference: RimReference;
}

/**
 * Recognises the context "Ask agent…" attached to a prompt when an agent replays the prompt's
 * blocks: the `rim://` link, as a link or as text on its own, or the hint, whole.
 *
 * @param block - One block of a replayed prompt.
 * @returns The chip and the ids the block names; `null` when the block is the person's own
 *   content, including text that only contains a link or the hint.
 */
export function replayedContext(block: ContentBlock): ReplayedContext | null {
  if (block.type === "resource_link") {
    const reference = parseRimReference(block.uri);
    if (reference === null) return null;
    const name = oneLine(block.name);
    const label = name !== "" ? `About: ${name}` : genericLabel(reference.messageId !== null);
    return { label, reference };
  }
  if (block.type !== "text") return null;
  const text = block.text.trim();
  const reference = parseRimReference(text) ?? hintReference(text);
  if (reference === null) return null;
  return { label: genericLabel(reference.messageId !== null), reference };
}

/** The chip of a replayed prompt whose link's name is not known. */
function genericLabel(aboutMessage: boolean): string {
  return aboutMessage ? ABOUT_A_MESSAGE : ABOUT_A_CHANNEL;
}
